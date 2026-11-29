# Reizigersbord

`/reizigers` uses the existing international blue board stylesheet, including its
Montserrat headings and Open Sans rows. `/api/reizigers` is a read-only current-day
projection with booking numbers, customer boarding/alighting stations, scheduled
times, endpoint measurements and separately labelled nearby-stop measurements.
No passenger names, contact information, document links or credentials are exposed.
The page and API send no-index headers; indexing prevention is not authentication.

## Selection and completeness

The existing Sanity Viewer connection reads only booking IDs, numbers, statuses
and dates, across tour, Interrail and ticket bookings. All pages are read and draft
versions supersede published versions. Cancelled and waiting-for-customer bookings
are excluded. Active central register legs overlapping today include overnight
arrivals and ongoing trips, not just today's booking departures. Backups and
separate booking keys are retained, with backups hidden by default.

The board also compares bookings spanning today with the register. Missing or
partial registration is shown as an explicit coverage warning. A day with no
train in an otherwise registered itinerary does not become a fictitious train.
Two registered dates indicate expected itinerary coverage, with genuine single-day
trips handled without inventing a second date. This is not a timetable-check claim.

## Operational evidence

Existing station collectors and operational measurement/journey archives are read.
Patrick's personal GTFS timetable and matching GTFS-RT stream use the existing
`REISSCHEMA_PATRICK_USER` and `REISSCHEMA_PATRICK_PASSWORD` server credentials.
The public generic realtime stream has different identifiers and is not substituted
for the personalised stream. Only matching trip IDs, stop IDs and sequence numbers
are joined; scheduled zero-delay defaults are never realtime evidence.

Matching checks train category, operating number, dated endpoints and planned
times. A nearby-stop fallback requires an ordered route containing both passenger
endpoints inside the dated leg window. Its delay is not promoted to a confirmed
arrival delay. The user-confirmed shared NDOV Nightjet delay is restricted to the
shared Dutch stations for the matching dated run.

Forecasts and realized times remain distinct. Old forecasts are marked stale;
missing evidence displays no live status. A failed booking/register read removes
the previous board rather than presenting cached selections as current. Failure
of one live source leaves other sources and the selected trips available.

The API caches for thirty seconds, booking selection for one minute and the
bounded timetable index for six hours. Index parsing runs in a bounded worker.
No new database, public domain, Sanity mutation, customer mail or itinerary change
is part of this feature.
