# The paper

A first draft of an arXiv paper about simpulse. Nothing here has been posted or submitted.

| File | What it is |
| --- | --- |
| `simpulse.tex`, `references.bib` | the paper |
| `numbers.tex` | every measured number as a macro; written by `measure.sh`, not by hand |
| `measure.sh` | runs every measurement, prints each number with its command, writes `numbers.tex` |
| `bench_simpy.py`, `bench_wasm.mjs`, `pictured_month.mjs` | programs that only `measure.sh` uses |

## Build

```sh
cd paper && latexmk simpulse.tex
```

`latexmkrc` turns MiKTeX's package installer off (`-disable-installer`). TeX Live does not know that option; remove it there. The packages used are lmodern, geometry, microtype, amsmath, booktabs, array, xcolor, listings, caption, natbib and hyperref.

arXiv runs LaTeX itself. An upload needs `simpulse.tex`, `numbers.tex`, `references.bib` and the generated `simpulse.bbl`. The LaTeX comments name files of this repository; arXiv makes the source public, so decide whether they stay.

## Measure again

```sh
export BLOOD=$HOME/.blood/bin/blood PYTHON=.venv/bin/python
paper/measure.sh                       # everything; faults and tests take many minutes
paper/measure.sh env queue parallel wasm memory   # what the wall-clock times need
```

**The wall-clock times now in the paper are provisional.** They were measured on 31 December 2026 while other programs kept the machine busy (the load average is in `numbers.tex`). Run the second line on a machine that does nothing else, then remove each `\quiet` mark in `simpulse.tex`, and the sentences in section 6 that call the times provisional. The instruction counts, test results and file sizes do not have this problem.

## Decisions for the author

1. **Title.** Working title: "simpulse: A Discrete-Event Simulation Library in Blood, Compared Event for Event with SimPy".
2. **Author line and affiliation.** Now "Gernot Ohner" (the git author name), without affiliation or address.
3. **Statement on the use of AI.** Section 1 has a paragraph, "How the library was built", which says that AI agents wrote most of the code, tests and documentation and the first draft of the paper. Decide whether it stays there, moves to a section on method or the acknowledgements, and how it is worded. See "What arXiv says" below.
4. **Category.** Candidates: cs.SE (testing and debugging, the main argument), cs.MS (mathematical software), cs.PF (its description names "queueing, and simulation"). A primary category and cross-lists can be combined.
5. **Licence of the paper.** arXiv offers CC BY 4.0, CC BY-SA 4.0, CC BY-NC-SA 4.0, CC BY-NC-ND 4.0, its own non-exclusive licence, and CC0. The choice cannot be changed later.
6. **SimPy's maintainers.** Section 5 lists behaviour of SimPy that nobody has reported from here. Decide whether to write to them before the paper is public.
7. **The repository.** It is public since 31 December 2026, at <https://github.com/gernot-ohner/simpulse>. The paper promises a script that reproduces its figures; section 9 has a place for the address, a tag and an archived copy.

## Which version the paper describes

Commit `7ebd818`, from which this branch was made. `main` has moved on since; run `measure.sh` again after a merge. The facts taken off the website on 31 December 2026 are in section 6 and, for the recorded SimPy programs, in section 4.1.

## Open in the text

Each of these is a red TODO in the PDF.

- Measure the times again on a quiet machine (Table 3, parallel replications, browser build).
- Plant the faults of `docs/spec.md` 4.8 again with a script. They were planted by hand, and some of their counts are out of date, so the paper gives only totals. The totals are as old as the counts.
- Repeat the reviewers' experiment with new faults, to know the present detection rate (Table 2 is from before the gaps were closed).
- State whether the CI runs on Linux pass.
- Check the claim that no event-for-event comparison of another library with SimPy has been published. It rests on a brief search.
- Acknowledgements.

## What arXiv says

Read on 31 December 2026.

- **AI tools** ([moderation policy](https://info.arxiv.org/help/moderation/index.html)): authors are required to report in the work any significant use of sophisticated tools, and generative text tools are named among them. Each author takes full responsibility for all contents however they were generated. AI tools should not be listed as authors.
- **Penalties** ([TechCrunch, 16 May 2026](https://techcrunch.com/2026/05/16/research-repository-arxiv-will-ban-authors-for-a-year-if-they-let-ai-do-all-the-work), quoting the chair of the computer science section): a submission with "incontrovertible evidence" that the authors did not check what a language model produced, for example invented references, leads to a ban of one year, and later submissions must first be accepted by a peer-reviewed venue. [CERN Courier](https://cerncourier.com/a/arxivs-one-strike-rule-on-ai/) reports it too. These are news reports; we did not find the rule on arXiv's own pages. The [code of conduct](https://info.arxiv.org/help/policies/code_of_conduct.html) does not mention AI and says only that violations may lead to a warning or suspension. It means that the author has to read and check every sentence and reference here before submitting.
- **Endorsement** ([endorsement](https://info.arxiv.org/help/endorsement.html)): a first submission to arXiv, or to a new category, needs an endorsement. Without an institutional address, that means asking an established arXiv author in the field.
- **Categories** ([taxonomy](https://arxiv.org/category_taxonomy)) and **licences** ([licences](https://info.arxiv.org/help/license/index.html)).

## References

Confirmed on 31 December 2026:

- Against the publisher's record at Crossref (authors, title, venue, year, volume, pages): all entries with a DOI except `zinoviev2024simpy`.
- On arXiv: `zinoviev2024simpy`, `chen1998metamorphic` (a report of 1998, posted in 2020).
- Against publishers' and booksellers' pages: `law2015simulation` (copyright 2015; one shop says February 2014; a sixth edition exists), `banks2010discrete` (published June 2009, copyright 2010).
- Against the project's own pages: `simpy`, `blood`, `concurrentsim`, `nexosim`. None of them gives a preferred citation that we found.
- `mckeeman1998differential` only through other works that cite it. The journal is not in Crossref, and no copy of the article could be fetched.

We confirmed that these works exist and are cited correctly. We did not read them in full; the statements about them rest on abstracts and general knowledge, and the author should check them.

**Unverified, and therefore not in the bibliography:** B. Li, "Days: Discrete-Event Network Simulation on Steroids" (frameworks in Rust and Python; relevant to related work). Title and author are confirmed, venue and year are not.
