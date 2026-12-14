; Highlights for Jai (type-centric AST).
;
; Directive words are anonymous tokens. A query cannot match the "#" prefix
; of a token, so every directive is listed by its exact text.
;
; Order matters: a later capture wins over an earlier one for the same node.

(comment) @comment @spell
(block_comment) @comment
(note) @attribute

(number) @number
(boolean) @boolean
(null) @constant.builtin
(uninitialized) @constant.builtin

(string_literal) @string
(escape_sequence) @string.escape
(here_string) @string
(here_string_delimiter) @string.special
(char_literal (string_literal) @string.special)

(context_type) @type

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
"`return" @keyword.return

"defer" @keyword
"`defer" @keyword

[
  "struct"
  "union"
  "enum"
  "enum_flags"
  "interface"
  "operator"
  "cast"
  "xx"
  "using"
  "remove"
  "push_context"
  "`push_context"
  "inline"
  "no_inline"
  "interface"
] @keyword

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
  "#caller_code"
  "#caller_location"
  "#char"
  "#code"
  "#command_line_arguments"
  "#compile_time"
  "#compiler"
  "#complete"
  "#cpp_method"
  "#cpp_return_type_is_non_pod"
  "#deprecated"
  "#discard"
  "#dump"
  "#elsewhere"
  "#entry_point"
  "#exists"
  "#expand"
  "#file"
  "#filepath"
  "#foreign"
  "#if"
  "#ifx"
  "#import"
  "#insert"
  "#insert_internal"
  "#intrinsic"
  "#library"
  "#line"
  "#load"
  "#location"
  "#modify"
  "#module_parameters"
  "#must"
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
  "#poke_name"
  "#procedure_name"
  "#procedure_of_call"
  "#program_export"
  "#run"
  "#scope_arguments"
  "#scope_bind"
  "#scope_body"
  "#scope_caller"
  "#scope_constants"
  "#scope_current"
  "#scope_export"
  "#scope_file"
  "#scope_ident"
  "#scope_make"
  "#scope_module"
  "#scope_parent"
  "#scope_returns"
  "#specified"
  "#string"
  "#symmetric"
  "#this"
  "#through"
  "#type"
  "#type_info_no_size_complaint"
  "#type_info_none"
  "#type_info_procedures_are_void_pointers"
] @keyword.directive

; Words that select a using variant: `using,except(...)`.
[
  "only"
  "except"
  "map"
] @keyword

(declaration type: (identifier) @type)
(parameter type: (identifier) @type)
(named_return type: (identifier) @type)
(pointer_type (identifier) @type)
(array_type element: (identifier) @type)
(member_type (identifier) @type)
(parameterized_type (identifier) @type)
(polymorphic_type name: (identifier) @type)
(polymorphic_type constraint: (identifier) @type)
(cast_expression type: (identifier) @type)
(postfix_cast type: (identifier) @type)
(struct_literal type: (identifier) @type)
(array_literal type: (identifier) @type)
(enum_type backing_type: (identifier) @type)
(struct_type tag_type: (identifier) @type)
(type_directive (identifier) @type)

((identifier) @type.builtin
  (#any-of? @type.builtin
    "int" "s8" "s16" "s32" "s64" "u8" "u16" "u32" "u64"
    "float" "float32" "float64" "bool" "string" "void"
    "Any" "Type" "Code" "Scope"))

(declaration
  name: (identifier) @function.definition
  value: (value_list (procedure)))

(declaration
  name: (identifier) @function.definition
  value: (value_list (inline_expression (procedure))))

(declaration
  name: (identifier) @type.definition
  value: (value_list (struct_type)))

(declaration
  name: (identifier) @type.definition
  value: (value_list (enum_type)))

(declaration
  name: (identifier) @type.definition
  value: (value_list (type_directive)))

(declaration
  name: (operator_name) @function.definition)

(call_expression
  function: (identifier) @function.call)

(call_expression
  function: (member_expression
    member: (identifier) @function.method))

(declaration
  name: (identifier) @variable.definition)

(for_statement
  name: (identifier) @variable.definition)

(for_statement
  expansion: (identifier) @variable.definition)

(while_statement
  name: (identifier) @variable.definition)

(declaration
  name: (identifier) @constant
  "::")

((identifier) @constant
  (#match? @constant "^_*[A-Z][A-Z0-9_]*$"))

(lambda_expression
  parameters: (identifier) @variable.parameter)

(named_return name: (identifier) @variable.parameter)
(parameter name: (identifier) @variable.parameter)

(struct_body
  (declaration name: (identifier) @property))

(member_expression member: (identifier) @property)
(named_argument name: (identifier) @property)
(named_literal_field name: (identifier) @property)
(named_value name: (identifier) @property)

(unary_dot member: (identifier) @constant)

(enum_body
  (declaration name: (identifier) @constant))

(enum_body
  (expression_statement (identifier) @constant))

(backtick_identifier) @variable.special

((identifier) @variable.special
  (#any-of? @variable.special "it" "it_index" "context" "temp"))

(modifier name: (identifier) @keyword.modifier)

(break_statement label: (identifier) @label)
(continue_statement label: (identifier) @label)

(asm_body) @embedded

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

(pointer_type
  "*" @punctuation.special)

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
  ",,"
] @punctuation.delimiter

(ERROR) @error
