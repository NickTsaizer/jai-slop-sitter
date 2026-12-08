; Highlights for Jai.
;
; Directive words are anonymous tokens. A query cannot match the "#" prefix of
; a token, so every directive is listed by its exact text.
;
; Order matters: a later capture wins over an earlier one for the same node.
; The generic ALL_CAPS constant rule is therefore placed before the type rules.

; -------------------------------------------------------------------- comments

(comment) @comment @spell

; -------------------------------------------------------------------- literals

(string) @string

(heredoc) @string.special

(char_literal) @character

(number) @number

(boolean) @boolean

[
  (null_literal)
  (uninitialized_literal)
] @constant.builtin

(context_literal) @variable.builtin

[
  (this_directive)
  (polymorph_variable)
] @variable.builtin

; -------------------------------------------------------------------- keywords

[
  "if"
  "ifx"
  "else"
  "then"
  "case"
] @keyword.conditional

[
  "for"
  "while"
  "continue"
] @keyword.repeat

"return" @keyword.return

"defer" @keyword

[
  "struct"
  "union"
  "enum"
  "enum_flags"
  "interface"
  "operator"
  "cast"
  "using"
  "remove"
  "push_context"
  "inline"
  "no_inline"
  "no_check"
  "xx"
  "trunc"
  (force_modifier) @keyword
] @keyword

; Words that select a directive variant: `#import,file`, `#library,system`.
[
  "dir"
  "file"
  "host"
  "system"
  "sandbox"
  "link_always"
  "no_dll"
  "no_static_library"
  "unshared"
  "stallable"
  "scope"
  "only"
  "except"
  "map"
] @keyword

; Directives.
[
  "#add_context"
  "#align"
  "#as"
  "#asm"
  "#assert"
  "#bake_arguments"
  "#bake_constants"
  "#bytes"
  "#c_call"
  "#char"
  "#code"
  "#complete"
  "#cpp_method"
  "#cpp_return_type_is_non_pod"
  "#deprecated"
  "#dump"
  "#dynamic_specialize"
  "#elsewhere"
  "#entry_point"
  "#exists"
  "#expand"
  "#foreign"
  "#if"
  "#ifx"
  "#import"
  "#insert"
  "#intrinsic"
  "#library"
  "#load"
  "#location"
  "#modify"
  "#module_parameters"
  "#no_abc"
  "#no_alias"
  "#no_aoc"
  "#no_call"
  "#no_context"
  "#no_debug"
  "#no_padding"
  "#no_reset"
  "#overlay"
  "#placeholder"
  "#procedure_name"
  "#procedure_of_call"
  "#program_export"
  "#run"
  "#scope_export"
  "#scope_file"
  "#scope_module"
  "#specified"
  "#symmetric"
  "#this"
  "#type"
  "#type_info_no_size_complaint"
  "#type_info_none"
  "#type_info_procedures_are_void_pointers"
] @keyword.directive

; These directives are the whole node, so they are matched as nodes.
[
  (caller_code_directive)
  (caller_location_directive)
  (compile_time_directive)
  (compiler_modifier)
  (deprecated_foreign_modifier)
  (file_directive)
  (filepath_directive)
  (line_directive)
  (through_statement)
] @keyword.directive

; Notes: `@NoProfile`, `@run_on:created(A)`, `@after:Group_Order.second`.
(note
  name: (identifier) @attribute)

(note
  value: (identifier) @attribute)

(note
  member: (identifier) @attribute)

; --------------------------------------------------------------------- modules

[
  (import_statement)
  (load_statement)
  (library_statement)
] @include

(import_statement
  module: (string) @module)

; ----------------------------------------------------------------------- types

; A definition names a type or a procedure, not a constant, even though it is
; also bound with `::`. Those two rules sit after the constant rules at the
; bottom of this file, because the later pattern wins.

(declaration
  type: (identifier) @type)

(procedure_return_item
  type: (identifier) @type)

(cast_expression
  type: (identifier) @type)

(struct_literal
  type: (identifier) @type)

(enum_definition
  base_type: (identifier) @type)

(type_array_expression
  element: (identifier) @type)

(using_member
  type: (identifier) @type)

(procedure_literal
  parameters: (parenthesized_list type: (identifier) @type))

(procedure_type
  parameters: (parenthesized_list type: (identifier) @type))

; Builtin types are ordinary names in Jai, so they are matched by text.
((identifier) @type.builtin
  (#any-of? @type.builtin
    "bool"
    "int"
    "float"
    "float32"
    "float64"
    "s8"
    "s16"
    "s32"
    "s64"
    "u8"
    "u16"
    "u32"
    "u64"
    "string"
    "Type"
    "Any"
    "void"))

; ------------------------------------------------------------------- functions

(postfix_expression
  function: (identifier) @function.call
  arguments: (parenthesized_list))

(postfix_expression
  function: (postfix_expression member: (identifier) @function.method)
  arguments: (parenthesized_list))

; ------------------------------------------------------------------- variables

; A declaration introduces a name. `@variable.definition` is the capture a theme
; can style differently from a plain use of the same name.
(declaration
  name: (identifier) @variable.definition)

(operator_declaration
  operator: (operator_symbol) @operator)

(multi_assignment
  name: (identifier) @variable)

(for_statement
  iterator: (identifier) @variable.definition)

(for_statement
  index: (identifier) @variable.definition)

(for_statement
  expansion: (identifier) @variable.definition)

; A constant is a binding with `::`, whatever its spelling: `KB :: 1000` and
; `Numbers :: Type.[s8, u8]` are constants, `x := 5` is not. Capitalization is
; only a habit, so `KiB` counts the same as `KB`.
(declaration
  name: (identifier) @constant
  operator: "::")

; A typed constant writes its value after a second colon: `n : int : 5`.
(declaration
  name: (identifier) @constant
  type: (_)
  operator: ":")

; A declaration whose value needs a block is a constant too, except the values
; that define a type or a procedure under that name.
(block_declaration
  name: (identifier) @constant
  operator: "::"
  value: [
    (heredoc)
    (ifx_expression)
    (run_statement)
  ])

; A `::` binding that defines a type or a procedure keeps its own capture.
; Last of all the name rules, so it also overrides the constant rule for the
; statement-prototype form `f :: (n: int) -> int;`, which is a declaration.
[(declaration
  name: (identifier) @type.definition
  value: [(struct_definition) (enum_definition)])
 (block_declaration
  name: (identifier) @type.definition
  value: [(struct_definition) (enum_definition)])]

[(declaration
  name: (identifier) @function.definition
  value: [(procedure_literal) (procedure_prototype)])
 (block_declaration
  name: (identifier) @function.definition
  value: [(procedure_literal) (procedure_prototype)])]

; Placed last so it wins for plain uses of a capitals name.
((identifier) @constant
  (#match? @constant "^_*[A-Z][A-Z0-9_]*$"))

(procedure_literal
  parameters: (parenthesized_list name: (identifier) @variable.parameter))

(procedure_type
  parameters: (parenthesized_list name: (identifier) @variable.parameter))

; A field in a struct body is a member, not a local.
(field_block
  (declaration name: (identifier) @property))

; ---------------------------------------------------------------------- fields

(postfix_expression
  member: (identifier) @property)

(struct_literal_member
  field: (identifier) @property)

(enum_shorthand
  name: (identifier) @constant)

; ------------------------------------------------------------------- operators

; Binding operators. `::` and `:=` declare a name, `:` binds a type to it, and
; the `=` of `x: T = v` initialises it. They are one construct, so they share
; one capture. Same for the `x : = v` form.
[
  "::"
  ":="
  ":"
] @operator

[
  "="
  "+"
  "-"
  "*"
  "/"
  "%"
  "&"
  "|"
  "^"
  "~"
  "!"
  "&&"
  "||"
  "=="
  "!="
  "<"
  ">"
  "<="
  ">="
  "<<"
  ">>"
  "<<<"
  ">>>"
  ".."
  "->"
  "=>"
  ".*"
  "+="
  "-="
  "*="
  "/="
  "%="
  "&="
  "|="
  "^="
  "&&="
  "||="
  "<<="
  ">>="
  "<<<="
  ">>>="
  "$"
  "$$"
] @operator

; `*` that marks a pointer type is not multiplication. This is the capture
; nvim-treesitter uses for pointer declarators in C. It must stay after the
; operator list so it wins for the star inside `pointer_expression`.
(pointer_expression
  "*" @punctuation.special)

; ------------------------------------------------------------------ punctuation

[
  "("
  ")"
  "{"
  "}"
  "["
  "]"
] @punctuation.bracket

[
  "."
  ","
  ";"
  "`"
  "@"
  ",,"
] @punctuation.delimiter

; ----------------------------------------------------------------------- errors

(ERROR) @error