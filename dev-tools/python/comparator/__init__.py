"""graph-comparator-service.

Layout:
    src/api.py              HTTP entry point (FastAPI) -- transport only
    src/cli.py              command-line entry point (argparse) -- transport only
    src/errors.py           GraphInputError / UnknownStepError -- the one error
                            vocabulary. Sits here, not in core/, because every
                            layer raises it: as a leaf module under an
                            import-free package it stays reachable from
                            anywhere without dragging a package __init__ along.
                            core/ re-exports both names.
    src/core/               the core:
                              spec.py    PipelineSpec -- the single input surface
                              runner.py  run(spec) -- the only domain logic
                              report.py  ComparisonResult / Finding (+ renderers)
    src/schemata/           notation representation: model (DomainSchema),
                            registry, graph_io, guards, plus the notation JSONs
                            in subfolders (ERD/, ...)
    src/normalization/      label normalisation -- a pure text library, no
                            networkx and no schema. See its DESIGN.md.
                            Solves LEXICAL variance: spelling, separators,
                            diacritics, stopwords, inflection, typos.
    src/semantics/          semantic relatedness of identifiers -- likewise a
                            pure text library, no networkx and no schema. See
                            its DESIGN.md. Solves SEMANTIC variance
                            (Kunde/Auftraggeber) and BUILDS ON normalization
                            rather than replacing it.
    src/structure/          label-free structural methods -- Weisfeiler-Lehman
                            colouring and the anchored VF2 probe. A GRAPH
                            library: unlike the two text libraries above it does
                            use networkx and the schema, but like them it belongs
                            to no step. Knows schemata/ and nothing else. See its
                            DESIGN.md.

Naming convention across the service:
    notation          the domain concept, used at the outer edge only
                      (spec.notation, --notation, provenance["notation"])
    schema            the resolved DomainSchema -- the name this object keeps
                      everywhere inside: runner, steps, compute(), helpers
    instance_schema   the draft-2020-12 JSON Schema of the wire form
                      (*.instance.schema.json) -- never the DomainSchema
    src/pipeline_modules/   pipeline steps (auto-discovered): base, registry,
                            and one subpackage per step: validate, normalize,
                            identical (default), isomorph, mapping, semantic.
                            Underscore-prefixed packages are helpers, never
                            steps (_helper, _deprecated).
"""

__version__ = "0.5.0"
