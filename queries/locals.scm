; Local scopes and definitions for Jai.
;
; Definitions are listed before the catch-all reference pattern so that a
; definition site is not also reported as a reference.

[
  (block)
  (struct_body)
  (enum_body)
  (procedure)
  (for_statement)
  (while_statement)
] @local.scope

(declaration
  name: (identifier) @local.definition.var)

(parameter
  name: (identifier) @local.definition.parameter)

(named_return
  name: (identifier) @local.definition.parameter)

(lambda_expression
  parameters: (identifier) @local.definition.parameter)

(for_statement
  name: (identifier) @local.definition.var)

(while_statement
  name: (identifier) @local.definition.var)

(identifier) @local.reference
