# Swiss timetable embeds

- /embed/bus-230-kandersteg: bus 230, Bahnhof / Victoria / Blausee / Frutigen.
- /embed/boot-interlaken-thun: both directions via Spiez.
- /embed/boot-interlaken-brienz-luzern: boats with the nearest compatible direct train.

All pages accept date=YYYY-MM-DD and direction=out|back. The combined page accepts margin=5|10|15 (default 10 minutes). This is a chosen connection buffer, not an official walking time or guaranteed connection. Source errors return HTTP 503; valid empty results remain distinct. Only source-provided scheduled times are shown; arrival is never inferred from departure. Arrival and departure stop boards are queried separately where OJP omits the counterpart at ThisCall.

The existing server-only OJP_API_KEY is reused. Five fixed OJP boards, shared directions, maximum eight cached dates per board, six-hour TTL. A single queue permits at most eight pending keys. Each source fetch retries at most once on network/5xx failure, 10 seconds per attempt. Persisted request counter limits this feature to 1000 attempts per Zurich calendar day within one process. Board-cache writes are throttled, so a restart can lose the latest two minutes of increments; this is not an account-wide hard quota. No extra polling jobs, customer data or Sanity writes.

A bus pattern is compressed only for three or more consecutive interior runs with the same exact stop offsets and a supported uniform interval. First/last buses, irregular runs and cancellations remain separate. Overnight times show +1. Connections are selected separately by direction, with canceled trains excluded.

Checks: node swiss-timetable.test.mjs and node test-swiss-timetable-browser.mjs; the full repository check includes both. Tests use fictitious inputs.
