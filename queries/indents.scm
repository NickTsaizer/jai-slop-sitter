; Indentation for Jai, in the nvim-treesitter vocabulary.
;
; A closing bracket both ends the region and de-indents itself.

[
  (block)
  (struct_body)
  (enum_body)
  (asm_statement)
  (argument_list)
  (parameter_list)
  (parenthesized_expression)
  (array_literal)
  (struct_literal)
  (brace_literal)
] @indent.begin

[
  ")"
  "]"
  "}"
] @indent.branch

[
  ")"
  "]"
  "}"
] @indent.end

[
  (comment)
  (string_literal)
  (here_string)
  (ERROR)
] @indent.auto
