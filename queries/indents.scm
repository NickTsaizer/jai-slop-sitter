; Indentation for Jai, in the nvim-treesitter vocabulary.
;
; A closing bracket both ends the region and de-indents itself.

[
  (block)
  (field_block)
  (asm_statement)
  (parenthesized_list)
  (array_literal)
  (struct_literal)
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
  (string)
  (heredoc)
  (ERROR)
] @indent.auto