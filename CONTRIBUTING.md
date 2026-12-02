# Contributing

Thanks for taking a look. This is a portfolio prototype, so issues and ideas are very welcome.

1. Fork and clone, then `cd app && npm ci`.
2. Change data only through `data/generate_data.py`, then run `python3 data/generate_data.py` and `cd app && npm run build:demo`. Re-running the generator must give byte-identical files.
3. Run `npm test` (and, with a throwaway database, `TEST_DATABASE_URL=... npm test`).
4. Keep every fact in the product traceable: no field without a buyer quote, no attributable number without a comparison cohort.
5. Open a pull request describing what changed and why.

By contributing you agree your work is licensed under the Apache License 2.0.
