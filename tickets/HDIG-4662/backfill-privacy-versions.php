<?php

// From /tests: docker compose -f /local/docker-compose.yml exec -T local_tokyo_api php < tickets/HDIG-4662/backfill-privacy-versions.php
use App\Models\Domain;
use App\Models\OfficeType;
use App\Models\PageVersion;
use App\Models\Template;
use App\Models\TemplatesQuickDesign;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

require 'vendor/autoload.php';
$app = require 'bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
set_exception_handler(static function (Throwable $error): void {
    file_put_contents('php://stderr', $error->getMessage() . PHP_EOL);
    exit(1);
});

if (DB::connection()->getConfig('host') !== 'local_mariadb') {
    throw new RuntimeException('Expected the local Compose MariaDB service.');
}

$officeUuid = (string) Str::uuid();
DB::beginTransaction();
try {
    $domain = Domain::where('code', 'harcourts')->firstOrFail();
    $types = OfficeType::orderBy('id')->limit(2)->pluck('id');
    if ($types->count() !== 2) {
        throw new RuntimeException('This regression needs two seeded office types.');
    }
    $author = DB::table('users')->min('id');
    $officeId = DB::table('offices')->insertGetId([
        'uuid' => $officeUuid, 'slug' => 'hdig-4662-' . $officeUuid, 'name' => 'HDIG-4662 QA',
        'onboarded' => 1, 'corporate' => 0, 'created_by' => $author,
    ]);
    DB::table('domain_offices')->insert(['office_id' => $officeId, 'domain_id' => $domain->id]);

    $policyId = DB::table('pages')->insertGetId([
        'uuid' => (string) Str::uuid(), 'slug' => 'privacy-policy', 'title' => 'Privacy Policy',
        'office_id' => $officeId, 'domain_id' => $domain->id, 'page_type' => 'office',
        'environment' => 'production', 'status' => 'published', 'created_by' => $author,
        'template_id' => Template::where('code', 'privacy-policy')->firstOrFail()->id,
    ]);
    $staging = DB::table('pages')->where([
        'office_id' => $officeId, 'domain_id' => $domain->id,
        'environment' => 'staging', 'slug' => 'privacy-policy',
    ]);
    $run = function (bool $apply) use ($officeUuid): string {
        $options = ['--office' => $officeUuid, '--domain' => 'harcourts'];
        if ($apply) {
            $options['--apply'] = true;
        }
        if (Artisan::call('offices:backfill-staging-pages', $options) !== 0) {
            throw new RuntimeException(Artisan::output());
        }
        return Artisan::output();
    };
    $expectReview = function (string $case) use ($staging, $run): void {
        $review = 'privacy-policy | Published privacy policy content is missing or contains placeholder text';
        $preview = $run(false);
        $afterPreview = $staging->count();
        $apply = $run(true);
        if (!str_contains($preview, $review) || $afterPreview !== 0
            || !str_contains($apply, $review) || $staging->count() !== 0) {
            throw new RuntimeException("$case should require review in both modes and create no staging policy.\n$preview$apply");
        }
        echo "PASS [$case] Preview and apply flagged the policy for review. No staging policy created.\n";
    };
    $expectReview('No published version');

    $addVersion = function (int $type, bool $published = true) use ($policyId, $author): PageVersion {
        return PageVersion::create([
            'page_id' => $policyId, 'office_type_id' => $type, 'created_by' => $author, 'published' => $published,
        ]);
    };
    $design = TemplatesQuickDesign::whereHas('templateGroups')->firstOrFail();
    $block = ['templates_quick_design_id' => $design->id, 'templates_group_id' => $design->templateGroups()->firstOrFail()->id];
    $placeholder = '<p>LOREM IPSUM IS SIMPLY DUMMY TEXT</p>';
    $firstText = '<p>Privacy policy for the first office type.</p>';
    $secondText = '<p>Privacy policy for the second office type.</p>';

    // This published version is superseded. Its placeholder must not block a later valid version.
    $addVersion($types[0])->quickdesigns()->create($block + ['content' => $placeholder]);
    $first = $addVersion($types[0]);
    $invalidBlock = $first->quickdesigns()->create($block + ['content' => $placeholder]);
    // Insert the valid published version last so the old first-version check would pass.
    $addVersion($types[1])->quickdesigns()->create($block + ['content' => $secondText]);
    $addVersion($types[1], false)->quickdesigns()->create($block + ['content' => $placeholder]);

    $expectReview('Valid latest version and a placeholder in the other office type');
    $invalidBlock->update(['content' => " \t\n "]);
    $expectReview('Whitespace-only content in the other office type');
    $invalidBlock->delete();
    $expectReview('No content block in the other office type');

    $first->quickdesigns()->create($block + ['content' => $firstText]);
    $extraBlock = $first->quickdesigns()->create($block + ['content' => $placeholder]);
    $expectReview('One version containing both real text and a placeholder');
    $extraBlock->delete();

    if (!str_contains($run(false), 'privacy-policy | Would copy') || $staging->exists()) {
        throw new RuntimeException('Preview should mark the corrected policy eligible without writing it.');
    }
    if (!str_contains($run(true), 'privacy-policy | Created staging page') || $staging->count() !== 1) {
        throw new RuntimeException('Apply should create one staging policy.');
    }
    $versions = DB::table('page_versions')->where('page_id', $staging->value('id'));
    $blocks = (clone $versions)->join('page_version_quick_designs as blocks', 'blocks.page_version_id', '=', 'page_versions.id')
        ->orderBy('office_type_id')->pluck('blocks.content', 'office_type_id')->all();
    if ($versions->count() !== 2 || $blocks !== [$types[0] => $firstText, $types[1] => $secondText]) {
        throw new RuntimeException('Expected only the two current published versions with their own content.');
    }
    echo "PASS Both valid office types copied. Superseded and draft placeholders excluded.\n";
    if (!str_contains($run(true), 'privacy-policy | Staging page already exists') || $staging->count() !== 1) {
        throw new RuntimeException('Repeated apply should preserve the existing staging policy.');
    }
    echo "PASS Repeated apply keeps one staging policy.\n";
} finally {
    DB::rollBack();
}
