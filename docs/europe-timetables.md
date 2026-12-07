# European timetable embeds

Four date-selectable, direction-separated pages use the existing red/blue embed styles:

- `/embed/brussel-lyon`
- `/embed/brussel-montpellier` (continues to the actual published terminus)
- `/embed/basel-milaan`
- `/embed/hamburg-kopenhagen`

`GET /api/europe-timetable?route=<slug>&date=YYYY-MM-DD&direction=out|back`
returns planned calls, explicitly distinguished from realtime. Endpoint rows show
departure/arrival only; actual intermediate calls have separate arrival and departure
rows. A station not called at is a dash. Different physical stations are separate.
Only direct trips are selected; timetable segments are never joined by proximity.

Stops shorter than five minutes show one planned time: departure in the first
half of the selected journey, arrival in the second half (arrival at an exact
midpoint tie). Position is measured by planned travel time, including calendar
dates for overnight trips. A dwell of five minutes or more keeps both events.
Mixed choices across trains share a row with an a./v. marker per cell; a long
stop in one train can keep two rows while a short-stop train has only one filled
cell. Missing/contradictory clocks are preserved rather than guessed. This is a
display projection: source stop times, connection logic and history stay intact.

## Sources and resource limits

SNCF's public national GTFS supplies the Brussels routes. Rejseplanen's public
GTFS supplies Hamburg–København. The source calendars, exceptions, pickup/dropoff
restrictions, and feed window determine available dates. No hardcoded timetable year.
Only trips calling Brussels/Hamburg are retained. The complete national stop-times
table is parsed incrementally in an isolated 256 MB worker, then discarded.
ZIP download ceiling 96 MiB; decoded stop-times ceiling 3 GiB; import timeout five
minutes. Only one import runs at a time. SQLite snapshots remain outside Git, under
`EUROPE_TIMETABLE_CACHE_DIR` or the process temporary directory.

Refresh on use after 24 hours; one request per source is coalesced, failures back
off for 15 minutes. A valid previous index can answer for up to seven days while
refresh runs. Cold starts return 503 and the page retries for up to five minutes.
Reads are serialized in 64 MB workers with a 15-second timeout; eight pending reads,
64 bounded response-cache entries. Inputs allow only configured routes, directions,
valid dates from seven days ago to two years ahead. Upstream data and labels are
escaped before rendering. No arbitrary feed URL is accepted from a visitor.

Basel–Milano uses the already available ÖBB/Scotty HAFAS provider with verified
Basel (8500010) and Milano Centrale (8300046) HAFAS station codes. Swiss DiDok
Italian codes must not be used in that provider. Only one-leg EC journeys with
complete planned endpoint calls qualify. The query pages forward until it passes
local midnight of the following day or the provider explicitly ends pagination;
a four-page limit without that evidence is an error, never a partial timetable.
A persistent six-hour cache holds 16 date/direction selections. Requests are
serialized, eight can be pending, failures back off for 15 minutes, and a persisted
128-request daily ceiling protects the provider. No OJP quota is consumed.
Swiss national GTFS and OJP were verified to end many trains at the border, so
they are not used to invent Italian times. Only planned times are used, even
when the response contains realtime predictions. No credentials enter public
responses, logs, test fixtures or Git. No Sanity writes or configuration changes.

Tests: `node europe-timetable.test.mjs`, `node test-europe-timetable-browser.mjs`.
All fixtures are fictional; live source probes are kept outside the repository.
