# GWAS Catalog (EBI)

## Base URL
```
https://www.ebi.ac.uk/gwas/rest/api/v2
```

v1 (`https://www.ebi.ac.uk/gwas/rest/api/...` with no `/v2`) was retired in August 2026 and every v1 path now answers **HTTP 410 Gone**. v2 is the only supported version.

## Auth
No API key required.

## Note: Responses wrap collections in `_embedded`, carry `_links` (`first`, `self`, `next`, `last`) and a `page` block. Query parameters are snake_case.

## Key Endpoints

| Endpoint | Description |
|----------|-------------|
| `/studies/{accession}` | Single study (e.g. GCST001633) |
| `/studies?pubmed_id={id}` | Studies by PubMed ID |
| `/studies?efo_id={efo_id}` | Studies by EFO term (e.g. EFO_0000400) |
| `/single-nucleotide-polymorphisms/{rsId}` | SNP details |
| `/single-nucleotide-polymorphisms?gene_name={gene}` | SNPs mapped to a gene |
| `/associations?rs_id={rsId}` | Associations for a SNP |
| `/associations?efo_id={efo_id}` | Associations for an EFO term |
| `/efo-traits?efo_trait={name}` | Free-text trait search |

The v1 `/search/findBy...` finders are gone; filter on the resource endpoint instead.

## Pagination
`?page=0&size=20` (zero-indexed, default size 20). Follow `_links.next.href` until absent.

## Example Calls
```
# Get a study
https://www.ebi.ac.uk/gwas/rest/api/v2/studies/GCST001633

# Associations for a SNP
https://www.ebi.ac.uk/gwas/rest/api/v2/associations?rs_id=rs7329174

# Search traits
https://www.ebi.ac.uk/gwas/rest/api/v2/efo-traits?efo_trait=diabetes&page=0&size=5
```

## Response Format
Results in `_embedded.studies[]`, `_embedded.associations[]`, `_embedded.snps[]` or `_embedded.efo_traits[]`. Association fields: `p_value`, `pvalue_mantissa`/`pvalue_exponent`, `risk_frequency`, `beta`, `ci_lower`/`ci_upper`, `accession_id`, `efo_traits[].efo_trait`, `mapped_genes[]`, `snp_effect_allele`. Study fields: `accession_id`, `disease_trait`, `efo_traits[]`, `pubmed_id`, `full_summary_stats_available`.

An rsID or trait with no hits returns **200 with `page.totalElements: 0`**, not a 404; only an unknown study accession 404s. Do not branch on 404 for "not found" on the filter endpoints.

## Rate Limits
No published limit. Bulk data via FTP at ftp.ebi.ac.uk/pub/databases/gwas/

Add `show_child_traits=true` to a trait query to include child terms, and `extended_geneset=true` to use the wider gene mapping v1 used. The endpoint catalogue is https://www.ebi.ac.uk/gwas/docs/programmatic-access/rest-api.
