# Polars review and execution scope

Reviewed 2026-10-01 for Polars 1.44.2 (Python >=3.10) and re-checked 2026-12-07
for Polars 2.2.0 (Python >=3.11; see the final section), using the published
Python wheel, public release notes, and official stable API/user documentation.
The native recipe suite ran on macOS ARM64, Python 3.13.3, with PyArrow 25.0.1,
pandas 3.0.6, NumPy 2.5.3, SQLAlchemy 2.1.1, fastexcel 0.21.0, XlsxWriter 3.2.9.
These are a tested combination, not minimum versions for every integration.

## Sources and corrected contracts

- [1.44 release notes](https://pola.rs/posts/polars-1-44/) and
  [1.44.2 release](https://github.com/pola-rs/polars/releases/tag/py-1.44.2):
  current version, conditional masking, SQL changes, and deprecations. The 1.44
  implementation masks unused elementwise branch inputs. The older `when`
  docstring saying all branches always execute is not an accurate description
  of every 1.44 query; native tests cover masked casts and failing gathers.
- [Collect](https://docs.pola.rs/api/python/stable/reference/lazyframe/api/polars.LazyFrame.collect.html),
  [streaming](https://docs.pola.rs/user-guide/concepts/streaming/), and
  [lazy API](https://docs.pola.rs/api/python/stable/reference/lazyframe/index.html):
  `engine="streaming"`, materialized output versus direct sinks, lazy schema I/O,
  optimizer boundaries and memory limitations. `collect` defaults to `auto`, which
  honors engine affinity and otherwise uses in-memory execution in 1.44.2 and
  streaming execution from 2.0. GPU
  needs compatible NVIDIA/CUDA hardware and `cudf-polars`; it is not tested here.
- [Join](https://docs.pola.rs/api/python/stable/reference/dataframe/api/polars.DataFrame.join.html),
  [as-of join](https://docs.pola.rs/api/python/stable/reference/dataframe/api/polars.DataFrame.join_asof.html),
  [window mapping](https://docs.pola.rs/api/python/stable/reference/expressions/api/polars.Expr.over.html),
  [lazy pivot](https://docs.pola.rs/api/python/stable/reference/lazyframe/api/polars.LazyFrame.pivot.html):
  cardinality, null policy, sorting/tolerance, row alignment, declared pivot levels.
- [Concat](https://docs.pola.rs/api/python/stable/reference/api/polars.concat.html):
  use `horizontal_extend` to intentionally pad shorter inputs. In 1.44.2 the
  compatibility wrapper still padded `horizontal` with a deprecation warning; 2.0
  made `horizontal` raise on unequal heights and deprecated `strict`. Validate
  heights and sample IDs explicitly instead of relying on a changing default.
- [I/O index](https://docs.pola.rs/api/python/stable/reference/io.html),
  [Excel](https://docs.pola.rs/api/python/stable/reference/api/polars.read_excel.html),
  [fastexcel](https://fastexcel.toucantoco.dev/fastexcel.html),
  [database read](https://docs.pola.rs/api/python/stable/reference/api/polars.read_database.html),
  [URI read](https://docs.pola.rs/api/python/stable/reference/api/polars.read_database_uri.html),
  [database write](https://docs.pola.rs/api/python/stable/reference/api/polars.DataFrame.write_database.html):
  source/file distinctions, sheet IDs/options, connection versus URI, driver-bound
  parameters, result batching, write mode, and distinct IPC file/stream methods.
- [Cloud storage](https://docs.pola.rs/user-guide/io/cloud-storage/),
  [Azure credentials](https://docs.pola.rs/api/python/stable/reference/api/polars.CredentialProviderAzure.html),
  [BigQuery RowIterator](https://docs.cloud.google.com/python/docs/reference/bigquery/latest/google.cloud.bigquery.table.RowIterator):
  provider credentials and native cloud transport, SDK-to-Arrow conversion. Polars
  and provider SDKs own transport/pagination; there are no custom REST endpoints
  in this skill. BigQuery `to_arrow()` loads all result pages into one Arrow table.
- [SQL](https://docs.pola.rs/user-guide/sql/intro/),
  [pandas migration](https://docs.pola.rs/user-guide/migration/pandas/),
  [missing data](https://docs.pola.rs/user-guide/expressions/missing-data/):
  local SQL versus database execution, no index alignment, null versus NaN, and
  conversion defaults. Scientific units and time-zone interpretation remain the
  caller's responsibility.

## Native validation and limits

The suite is not vendored in this skill. It lives in the upstream
[K-Dense-AI/scientific-agent-skills](https://github.com/K-Dense-AI/scientific-agent-skills)
repository as `tests/polars/test_recipes.py`; from a checkout of that repository, run
`python tests/run_all.py --isolated polars` (needs `uv`; its isolated environment
pins `polars==1.44.2` in `tests/skill-requirements.toml`). The suite
checks leading-zero IDs, CSV record skipping and invalid casts; duplicate raw
headers; null/NaN/infinity and statistical conventions; optimizer-preserving
filters; expression contexts/pipe; join cardinality and as-of alignment;
concatenation and eager/lazy pivots; window layout/time order; local
CSV/Parquet/JSON/NDJSON/IPC/Excel round trips; SQLite parameters/batches/write
policy; local SQL; and Arrow/pandas/NumPy conversion semantics.

This is small synthetic correctness testing, not a throughput, peak-memory,
out-of-core, or GPU benchmark. Remote S3/Azure/GCS, PostgreSQL/MySQL,
ConnectorX/ADBC, and BigQuery examples were checked against documentation and
signatures, not authenticated services. Their credentials, driver installation,
network access, permissions, and provider costs require deployment-specific
validation. Example fragments with undefined inputs or `...` are illustrative;
they are not complete stand-alone programs. No real research dataset was used in
either review.

## Polars 2.2.0 re-check (2026-12-07)

Sources: the [2.0 upgrade guide](https://docs.pola.rs/releases/upgrade/2/) and the
[py-2.0.0](https://github.com/pola-rs/polars/releases/tag/py-2.0.0),
[py-2.1.0](https://github.com/pola-rs/polars/releases/tag/py-2.1.0), and
[py-2.2.0](https://github.com/pola-rs/polars/releases/tag/py-2.2.0) release notes.
Run on Linux x86-64 with Python 3.11.2, PyArrow 26.0.1, pandas 3.1.2, NumPy 2.4.6,
SQLAlchemy 2.1.10, fastexcel 0.22.0, and XlsxWriter 3.3.5, against both 1.44.2
and 2.2.0:

- Every Python block in this skill, statement by statement on small fixtures. The
  only new 2.2.0 failure was `read_csv(n_threads=...)`, which 2.0 removed. Eager
  `group_by`/`unique` output order also varied between two runs of the same
  version, so it is not a 2.x change.
- The recipe suite described above: all 22 pass on 1.44.2. On 2.2.0, two fail only
  on removed parameters (`read_csv(n_threads=...)`, `read_ipc(memory_map=...)`), and
  `concat(strict=True)` emits a deprecation warning.
- Targeted checks: a plain `collect()` runs the streaming engine and eager methods
  do not; a 2-million-row lazy left join keeps the left order on 1.44.2 but not on
  2.2.0, and `maintain_order="left"` or `Config.set_engine_affinity("in-memory")`
  restores it; the upgrade guide's lazy `unpivot` reordering reproduces;
  `concat(how="horizontal")`, `explode`, CSV `schema`/`columns`/headerless naming,
  the removed APIs, the `Int128` supertype, and string-to-temporal casts behave as
  the guide states.

GPU, cloud object stores, remote databases, BigQuery, and throughput or peak memory
were not re-checked on 2.2.0.
