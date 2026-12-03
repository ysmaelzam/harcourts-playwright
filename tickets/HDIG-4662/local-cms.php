<?php
use App\Http\Controllers\OfficeController;
use App\Http\Controllers\PageController;
use App\Models\Office;
use App\Models\Role;
use App\Models\User;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

require 'vendor/autoload.php';
$diagnostics = fopen('php://stderr', 'w');
$app = require 'bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
if (DB::connection()->getConfig('host') !== 'local_mariadb') {
    throw new RuntimeException('Expected the local Compose MariaDB service');
}
config(['filesystems.disks.s3' => ['driver'=>'local', 'root'=>sys_get_temp_dir().'/hdig-4662-assets-'.Str::uuid()],
        'cache.default' => 'array', 'mail.default'=>'array']);
Http::fake();
Queue::fake();
DB::beginTransaction();
$status = 0;
$browserFixture = ['pages' => []];
$slug = 'hdig-4662-verify-'.Str::uuid();
try {
    if (Office::where(['onboarded'=>0,'corporate'=>0])->exists() ||
        DB::table('team_members')->where(['onboarded'=>0,'is_active'=>1])->exists()) {
        throw new RuntimeException('Other onboarding is pending');
    }
    $previous = Office::where(['onboarded' => 1, 'corporate' => 0])
        ->whereHas('domains', fn ($query) => $query->where('domains.code', 'harcourts'))
        ->whereHas('locale', fn ($query) => $query->where('code', 'au'))
        ->whereHas('officeType', fn ($query) => $query->where('name', 'basic'))
        ->whereIn('id', DB::table('pages')->select('office_id')->whereNull('deleted_at'))
        ->orderBy('id')->firstOrFail();
    $existingPages = DB::table('pages')->where('office_id', $previous->id)->orderBy('id');
    $before = $existingPages->get()->toJson();
    $domain = $previous->domains()->where('code','harcourts')->firstOrFail();
    $actor = (new User)->forceFill(['id'=>$previous->created_by, 'domain_id'=>$domain->id,'office_id'=>$previous->id]);
    $actor->setRelation('domain',$domain)->setRelation('office',$previous)->setRelation('teamMember',null)
          ->setRelation('role',(new Role)->forceFill(['name'=>'admin']));
    Auth::setUser($actor);
    $result = app(OfficeController::class)->store(Request::create('/api/offices','POST',[
        'name' => 'HDIG 4662 Rollback Check', 'email'=>'office@example.test', 'slug'=>$slug,
        'locale_id'=>$previous->locale->uuid,'office_type_uuid'=>$previous->officeType->uuid,'domain_ids'=>[$domain->uuid]
    ]));
    if ($result->getStatusCode() !== 200) {
        throw new RuntimeException('Office creation returned '.$result->getStatusCode());
    }
    $office = Office::where('slug',$slug)->firstOrFail();
    $browserFixture['office'] = ['uuid' => $office->uuid, 'name' => $office->name, 'slug' => $office->slug,
        'locale' => ['code' => 'au', 'name' => 'Australia'], 'type' => ['name' => 'basic'], 'corporate' => false];
    $browserFixture['domain'] = ['uuid' => $domain->uuid, 'name' => 'Harcourts', 'code' => 'harcourts', 'domain' => 'local.com'];
    fwrite($diagnostics, 'CMS office creation returned 200' . PHP_EOL);
    $pageSnapshot = [];
    // This synthetic office has no pages until the normal scheduled command runs.
    if (DB::table('pages')->where('office_id', $office->id)->exists()) {
        throw new RuntimeException('Expected a fresh office with no CMS pages');
    }
    // Reset the in-process controller identity before running Artisan.
    Auth::forgetGuards();
    for ($run=1; $run<=2; ++$run) {
        if (Artisan::call('generate:menupages') !== 0) {
            throw new RuntimeException('Onboarding failed');
        }
        $policyIds = DB::table('pages')->where(['office_id'=>$office->id,'slug'=>'privacy-policy'])->pluck('id');
        $policies = DB::table('page_versions AS v')->join('page_version_quick_designs AS q','q.page_version_id','=','v.id')
            ->whereIn('v.page_id',$policyIds)->where('v.published',1)->where('q.content','like','%Harcourts Group (Australia)%')
            ->groupBy('v.page_id')->pluck(DB::raw('COUNT(*)'),'v.page_id')->all();
        if (count($policies) !== 2 || array_sum($policies) !== 2) {
            throw new RuntimeException('Expected one populated published version per privacy policy');
        }
        Auth::setUser($actor);
        foreach (['production','staging'] as $environment) {
            $list = app(PageController::class)->index(Request::create('/api/pages','GET',[
                'office_id'=>$office->uuid,'domain_id'=>$domain->uuid,'environment'=>$environment
            ]));
            $pages = collect($list->getData(true)['data'] ?? [])->sortBy('slug')->values();
            if ($list->getStatusCode() !== 200 || $pages->pluck('slug')->all() !== ['/','privacy-policy'] ||
                $pages->pluck('status')->all() !== ['published','published']) {
                throw new RuntimeException('Pages listing failed for '.$environment.' ('.$list->getStatusCode().')');
            }
            $rows = $pages->map(fn ($page) => array_intersect_key($page, array_flip([
                'uuid', 'title', 'slug', 'environment', 'status', 'is_default_page', 'page_type', 'created_at', 'updated_at',
            ])))->all();
            if ($run === 2 && $rows !== $pageSnapshot[$environment]) {
                throw new RuntimeException('The second cron run changed the existing pages');
            }
            $pageSnapshot[$environment] = $rows;
            $browserFixture['pages'][$environment] = $rows;
            fwrite($diagnostics, "Run {$run}, {$environment}: both pages published" . PHP_EOL);
        }
        Auth::forgetGuards();
    }
    if ($existingPages->get()->toJson() !== $before) {
        throw new RuntimeException('The previously onboarded office changed');
    }
    fwrite($diagnostics, 'Previously onboarded office unchanged' . PHP_EOL);
} catch (Throwable $error) {
    $status = 1;
    fwrite($diagnostics, get_class($error) . ' at ' . basename($error->getFile()) . ':' . $error->getLine() . PHP_EOL);
    if ($error instanceof RuntimeException && get_class($error) === RuntimeException::class) fwrite($diagnostics, $error->getMessage() . PHP_EOL);
} finally {
    DB::rollBack();
}
if (Office::where('slug',$slug)->exists()) exit(1);
fwrite($diagnostics, 'Rolled back test office' . PHP_EOL);
if ($status === 0) echo json_encode($browserFixture, JSON_THROW_ON_ERROR), PHP_EOL;
exit($status);
