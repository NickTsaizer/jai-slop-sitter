; Local scopes and definitions for Jai.
;
; Definitions are listed before the catch-all reference pattern so that a
; definition site is not also reported as a reference.

[
  (block)
  (field_block)
  (procedure_literal)
  (procedure_type)
  (for_statement)
  (while_statement)
] @local.scope

(declaration
  name: (identifier) @local.definition.var)

(multi_assignment
  name: (identifier) @local.definition.var)

(for_statement
  iterator: (identifier) @local.definition.var)

(for_statement
  index: (identifier) @local.definition.var)

(for_statement
  expansion: (identifier) @local.definition.var)

(procedure_literal
  parameters: (parenthesized_list name: (identifier) @local.definition.parameter))

(procedure_type
  parameters: (parenthesized_list name: (identifier) @local.definition.parameter))

(procedure_return_item
  name: (identifier) @local.definition.var)

(identifier) @local.reference