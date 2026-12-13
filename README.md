# jai-slop-sitter

A tree-sitter grammar for the Jai programming language.

This repository contains a clean-room grammar (`grammar.js`), a hand-written
external scanner (`src/scanner.c`), the generated parser (`src/parser.c`),
editor queries for highlighting, locals, folding, and indentation, and a
corpus test suite. Editors and other tree-sitter consumers use it to parse
Jai source code for syntax highlighting, code navigation, folding, and
indentation.

The grammar was written from scratch against the sources shipped with Jai
itself — `how_to/`, `examples/`, and `modules/` (in particular the compiler's
own pretty-printer, `modules/Program_Print/module.jai`) — plus the Jai
Community Library wiki. No pre-existing Jai grammar was consulted.

## Status

Version 0.1.0. The grammar is usable and under active development.

Measured on 2026-12-13 with tree-sitter CLI 0.25.10:

- Corpus tests: **147/147 pass** (`tree-sitter test`).
- All **719 `.jai` files** in the Jai distribution sources (`how_to/`,
  `examples/`, `modules/`, and related trees) parse with **no `ERROR` or
  `MISSING` nodes**.

## Features

- Declarations and assignments are distinct node types: `x := 1`, `x: int`,
  and `X :: v` produce a `declaration`, while `x = 1` and `x += 1` produce an
  `assignment`. Highlighters can therefore colour a newly introduced name
  differently from an assignment target.
- Jai has no separate type syntax — a type is an expression. This grammar
  follows suit: declarations bind both type and value positions to
  expressions, so `[4] float`, `*Thing`, and `(a: int) -> int` all parse
  naturally.
- Procedures, procedure literals and types, foreign prototypes, and operator
  and cast definitions.
- `struct`, `union`, `enum`, `enum_flags`, and `interface` bodies.
- Control flow: `if`/`else`, `ifx`, `for` (including arithmetic range bounds
  and quoted iterators), `while`, and `case`.
- `using` (including overlay and `as` aliases), `remove`, `push_context`,
  and `#insert` statement variants.
- Directives and modifiers, including `#align`, the `#foreign*` family,
  `#import` with parameter lists, and statement prefixes such as `#no_reset`.
- Heredoc string literals (`#string DELIMITER ... DELIMITER`) with options
  such as `#string,cr` and `#string,\%`, handled by the external scanner.
- Nested block comments.
- Queries for highlighting, local definitions/references, folding, and
  indentation.

## Example

```jai
#import "Basic"; // (import_statement [0, 0] - [0, 15]
//   module: (string [0, 8] - [0, 15]))

main :: () { // (block_declaration [2, 0] - [13, 1]
//   name: (identifier [2, 0] - [2, 4])
//   value: (procedure_literal [2, 8] - [13, 1]
//     parameters: (parenthesized_list [2, 8] - [2, 10])
//     body: (block [2, 11] - [13, 1]
//       (declaration [3, 4] - [5, 7]
//         name: (identifier [3, 4] - [3, 11])
//         type: (heredoc [3, 13] - [5, 7]))
//       (expression_statement [6, 4] - [6, 18]
//         (postfix_expression [6, 4] - [6, 18]
//           function: (identifier [6, 4] - [6, 9])
//           arguments: (parenthesized_list [6, 9] - [6, 18]
//             value: (identifier [6, 10] - [6, 17]))))
//       (declaration [8, 4] - [8, 14]
//         name: (identifier [8, 4] - [8, 9])
//         value: (number [8, 13] - [8, 14]))
//       (for_statement [9, 4] - [11, 5]
//         iterator: (identifier [9, 8] - [9, 13])
//         iterable: (range_expression [9, 15] - [9, 19]
//           start: (number [9, 15] - [9, 16])
//           end: (number [9, 18] - [9, 19]))
//         body: (block [9, 20] - [11, 5]
//           (assignment [10, 8] - [10, 22]
//             left: (identifier [10, 8] - [10, 13])
//             right: (identifier [10, 17] - [10, 22]))))
//       (expression_statement [12, 4] - [12, 23]
//         (postfix_expression [12, 4] - [12, 23]
//           function: (identifier [12, 4] - [12, 9])
//           arguments: (parenthesized_list [12, 9] - [12, 23]
//             value: (string [12, 10] - [12, 15])
//             value: (identifier [12, 17] - [12, 22]))))))))
    message: #string END
    hello
    END;
    // (declaration [3, 4] - [5, 7]
    //   name: (identifier [3, 4] - [3, 11])
    //   type: (heredoc [3, 13] - [5, 7]))
    print(message); // (expression_statement [6, 4] - [6, 18]
    //   (postfix_expression [6, 4] - [6, 18]
    //     function: (identifier [6, 4] - [6, 9])
    //     arguments: (parenthesized_list [6, 9] - [6, 18]
    //       value: (identifier [6, 10] - [6, 17]))))

    total := 0; // (declaration [8, 4] - [8, 14]
    //   name: (identifier [8, 4] - [8, 9])
    //   value: (number [8, 13] - [8, 14]))
    for value: 0..5 { // (for_statement [9, 4] - [11, 5]
    //   iterator: (identifier [9, 8] - [9, 13])
    //   iterable: (range_expression [9, 15] - [9, 19]
    //     start: (number [9, 15] - [9, 16])
    //     end: (number [9, 18] - [9, 19]))
    //   body: (block [9, 20] - [11, 5]
    //     (assignment [10, 8] - [10, 22]
    //       left: (identifier [10, 8] - [10, 13])
    //       right: (identifier [10, 17] - [10, 22]))))
        total += value; // (assignment [10, 8] - [10, 22]
        //   left: (identifier [10, 8] - [10, 13])
        //   right: (identifier [10, 17] - [10, 22]))
    }
    print("%\n", total); // (expression_statement [12, 4] - [12, 23]
    //   (postfix_expression [12, 4] - [12, 23]
    //     function: (identifier [12, 4] - [12, 9])
    //     arguments: (parenthesized_list [12, 9] - [12, 23]
    //       value: (string [12, 10] - [12, 15])
    //       value: (identifier [12, 17] - [12, 22]))))
}
```

## Installation

The parser is distributed as C source (`src/parser.c` plus `src/scanner.c`),
so most editors can build it directly from this repository. The grammar name
registered with tree-sitter is `jai`.

### Tree-sitter CLI

```sh
git clone https://github.com/NickTsaizer/jai-slop-sitter.git
cd jai-slop-sitter
tree-sitter test
tree-sitter parse path/to/file.jai
tree-sitter highlight path/to/file.jai
```

### Neovim (nvim-treesitter)

Register the parser source, then enable highlighting and indentation:

```lua
local parsers = require("nvim-treesitter.parsers")
parsers.get_parser_configs().jai = {
  install_info = {
    url = "https://github.com/NickTsaizer/jai-slop-sitter",
    files = { "src/parser.c", "src/scanner.c" },
    branch = "main",
  },
}

require("nvim-treesitter.configs").setup({
  ensure_installed = { "jai" },
  highlight = { enable = true },
  indent = { enable = true },
})
```

With the current nvim-treesitter, install the parser from this repository
into your parser install directory and associate the `*.jai` file extension
with the `jai` language instead.

### Helix

Add a grammar and a language entry to `languages.toml` and build with
`:TreeSitterBuild`:

```toml
[[grammar]]
name = "jai"
source = { git = "https://github.com/NickTsaizer/jai-slop-sitter", rev = "main" }

[[language]]
name = "jai"
scope = "source.jai"
file-types = ["jai"]
language-id = "Jai"
```

### Emacs (built-in tree-sitter)

```elisp
(add-to-list 'treesit-language-source-alist
             '(jai "https://github.com/NickTsaizer/jai-slop-sitter" "main" "src"))
(treesit-install-language-grammar 'jai)
```

## Development

Requirements: [tree-sitter CLI](https://tree-sitter.github.io/tree-sitter/)
(tested with 0.25.10) and Node.js (for `grammar.js`).

```sh
tree-sitter generate   # regenerate src/parser.c, grammar.json, node-types.json
tree-sitter test       # run the corpus tests in test/corpus/
tree-sitter parse path/to/file.jai
```

Warning: `tree-sitter generate` is expensive for this grammar. The generated
`src/parser.c` is about 96 MB and generation takes several minutes and
several gigabytes of RAM. End users and editor integrations do not need to
regenerate anything — they compile the committed `src/parser.c`. Only
regenerate after changing `grammar.js` or `src/scanner.c`, and commit the
result together with the grammar change.

## Repository layout

| Path | Contents |
| --- | --- |
| `grammar.js` | The grammar definition. |
| `src/scanner.c` | External scanner: heredocs, nested block comments, and the lookahead that distinguishes declarations, multi-assignments, literal types, named arguments, ranges, and case switches. |
| `src/parser.c` | Generated parser. Do not edit by hand. |
| `src/grammar.json`, `src/node-types.json` | Generated grammar and node type metadata. |
| `src/tree_sitter/` | Tree-sitter runtime headers used by the generated parser. |
| `queries/` | `highlights.scm`, `locals.scm`, `folds.scm`, `indents.scm`. |
| `test/corpus/` | Corpus tests (source snippets with expected trees). |
| `test/fixtures/` | Heredoc fixture files. |
| `tree-sitter.json` | Grammar metadata for tree-sitter tooling. |

## License

MIT. See [LICENSE](LICENSE).
