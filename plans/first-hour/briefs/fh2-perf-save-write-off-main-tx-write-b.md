# fh2-perf-save-write-off-main-tx-write-b

## Review carry-over

Before pointer-mode durability is used in production, verify that the pointer-named IndexedDB generation exists and passes the same digest and byte-length checks as the load path before reporting the staged body durable. The current synchronous relay can validate pointer metadata and staged bytes, but cannot await the asynchronous blob load.
