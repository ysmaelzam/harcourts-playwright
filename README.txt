Harcourts browser testing in Docker

Architecture
  runner: Alpine Linux + Node 22 + Playwright Test 1.65.0.
  browser: official Playwright 1.65.0 Ubuntu image with bundled Chromium.
  desktop: optional visible Chromium for SSO/MFA through local noVNC.
  report: optional Alpine service serving the latest HTML report locally.

Playwright's bundled browsers do not support Alpine/musl, so the Alpine runner
connects to the supported browser image over the private Compose network.
Runner and browser versions are pinned together. Keep package.json, its lock
file and docker/browser.Dockerfile on the same Playwright version.
Official documentation: https://playwright.dev/docs/docker

Quick start (from this directory)
  ./qa build
  ./qa smoke --repeat 3
  ./qa report
  Open http://127.0.0.1:9323
  ./qa stop

The three platform smoke checks use synthetic pages. They prove browser
navigation, JavaScript/HTML inspection, form interactions, request/response
inspection and download transfer between the two containers. They do not test
the application or claim that any Jira ticket passes.

SSO login
  ./qa login --env staging --base-url https://YOUR-STAGING-ADMIN-HOST
  Open the printed http://127.0.0.1:7900/vnc.html URL.
  Complete sign-in and MFA, then navigate to a signed-in application page.
  Return to the terminal and press Enter to save the session.
  The desktop container stops when this command finishes.

Sessions stay in .auth/<environment>.json with private file permissions.
They are reused until expiry; rerun login when necessary. Do not commit or
share .auth files. Reports and traces can contain application data and remain
local under results/. Neither directory is copied into Docker images.

Ticket tests
  Existing Jira folders are mounted read-only from ../Volumes/_JIRA.
  Put Playwright tests in:
    ../Volumes/_JIRA/<KEY>-<description>/tests/browser/*.spec.ts
  Use examples/ticket.spec.ts as a starting point, adapting its expected checks.
  Then run:
    ./qa run HDIG-5448 --env staging --base-url https://YOUR-STAGING-ADMIN-HOST
    ./qa run HDIG-5448 --env staging --repeat 3

A ticket needs a browser suite before it can be run. The saved Angular/Karma
component tests are a separate suite and are not Playwright browser tests.
This tool reads local ticket folders; it does not fetch or modify Jira.

Local application access
  Container localhost is the container, not the host computer.
  The default local URL is http://host.docker.internal:4200.
  Use --base-url or QA_LOCAL_URL for another application port/domain.
  Host services bound only to 127.0.0.1 are not reachable through the host
  gateway; use a container-reachable application address or Docker network.
  API URLs embedded in the frontend must also be reachable from the browser
  container; changing the base URL alone does not rewrite API URLs.
  Staging defaults to https://tokyo.cloudhi.io; override it for your admin host.
  Existing local application containers are not started or modified by this stack.

Results and inspection
  Each run saves results/<ticket-or-smoke>/<timestamp>/ with JSON results,
  an HTML report, failure screenshots/videos/traces and downloaded artifacts.
  results/latest points to the latest run.
  ./qa report starts the viewer on loopback only; ./qa stop stops the stack.
  Tests run serially with no automatic retries, so failures remain visible.
  --repeat N deliberately runs each test N times.

Configuration
  Optional: copy .env.example to .env and adjust non-secret URLs/ports/JIRA_ROOT.
  ./qa automatically sets the host UID/GID to avoid root-owned results.
  Browser control port 3000 is internal, with no host port published.
  Desktop 7900 and report 9323 are published only on 127.0.0.1.

Equivalent Docker Compose commands
  docker compose build runner browser
  docker compose run --rm runner smoke --repeat 3
  docker compose --profile report up -d report
  docker compose --profile desktop --profile report down

HDIG-5448 live regression suite
  A browser suite now exists in its Jira folder under tests/browser/.
  Run: ./qa run HDIG-5448 --env staging --repeat 3
  To select one scenario: add --grep "duplicate requests".
  The suite includes real exports and cancellation. Completed exports send
  staging notification emails to the configured developer recipients.
  A private staging session has been saved; renew it when it expires.
