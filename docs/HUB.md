# Travel tools and data operations

Use database revision 0017_hub and rebuild the frontend. No additional service or payment is needed for the local dashboard.

## Route alerts

In Smart notifications, choose two metro stations or use Watch route in Saved places. A shareable link contains only station IDs. Checks start after the visitor selects Start checks. The open page checks every 15 minutes, subject to background timer throttling. Closing it or navigating away ends monitoring. Browser notifications require permission and a secure context or localhost. The service worker handles notification clicks only, without background tracking or caching private pages.

Rain checks cover the endpoints, with a threshold of 60 percent probability or a positive precipitation estimate. Road alerts use the first road route and observed delays only. Coverage from bus observations can be partial. Metro alerts use matching lines in the station itinerary. Owners can publish or withdraw two-hour notices under Data operations. These are manually curated, without an operator disruption feed.

Mobile numbers are optional at registration and user login. An explicit checkbox is required. Registered users can remove their number under Smart notifications. The contacts table stores the number and consent timestamp in the local database. Only the last four digits are returned by the account API. Protect local backups as personal records. No number is sent to a messaging provider. SMS delivery requires provider setup, recipient verification and delivery controls before activation.

## Offline guide

Download an HTML snapshot while online. Open the file directly, even after signing out. The map links numbered stops to station entries. Line order, interchanges, nearby amenities and emergency information are included when available. The file contains public information only and does not auto-update.

## Owner dashboard

Data operations includes pipeline stage counts and the most recent 20 runs, a row validation score, lineage for the latest 100 summaries, weather request budgets, storage by schema, a virtual sensor twin with illustrative 3D geometry, aggregate journeys and downloadable reports. Counts refresh every 30 seconds while displayed, sensor frames every five seconds. The validation score is 100 times one minus rejected rows divided by rows read. It does not score freshness. Database row estimates come from PostgreSQL statistics.

Request budgets use locally counted outbound current-weather attempts from installation, UTC days and months, and illustrative free plan limits. They exclude other clients, background ingest, browser cache hits and unmetered requests. They do not enforce billing limits. Journeys count registered-user tab transitions within 30 minutes during the last 30 days. No email, phone number or destination is returned.

The API worker updates report snapshots on start and hourly while running. Daily snapshots cover registered page visits, pipeline runs, rows read and rejected. Storage snapshots start at installation. Up to 63 recent days are rebuilt from available records and reports older than 365 days are removed at refresh. Weekly and monthly views roll up these rows. Print to PDF or download CSV from Automated reports. No external delivery is scheduled.
