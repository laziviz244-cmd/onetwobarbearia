# Architecture rules
- Public settings reads are limited to business hours; other settings use the protected admin endpoint to prevent future configuration exposure.
- Edge-function regression tests execute the actual handler in an isolated runtime with a mocked database client to verify validation and owner filters without changing live data.