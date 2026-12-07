/* eslint-disable no-unused-vars */
/**
 * Jai grammar for tree-sitter.
 *
 * Written from scratch against the Jai sources that ship in this repo:
 * `how_to/`, `examples/`, `modules/` (in particular the compiler's own
 * pretty-printer, `modules/Program_Print/module.jai`), plus the Jai
 * Community Library wiki. No pre-existing Jai grammar was consulted.
 *
 * Two design points worth knowing before reading on:
 *
 * 1. Jai has no separate type syntax. A type is an expression, so `int`,
 *    `[4] float`, `*Thing` and `(a: int) -> int` all parse as expressions.
 *    That is why declarations bind to `_expression` for both their type and
 *    their value instead of to a dedicated `_type` rule.
 *
 * 2. Introducing a name (`x := 1`, `x: T = v`, `x: T`, `X :: v`, `a, b := f()`)
 *    produces a `declaration` node. Storing a new value in an existing name
 *    (`x = 1`, `x += 1`) produces an `assignment`. The two never share a node
 *    type, so highlighters can colour the introduced name differently from
 *    the assignment target.
 */

// Shared by `declaration` and `block_declaration`: they differ only in which
// binding can follow the name list.
function declaration_rule($, binding) {
  return seq(
    repeat($._declaration_prefix),
    optional(choice('$$', '$')),
    field('name', alias($.declaration_identifier, $.identifier)),
    // Jai permits ignored multi-return targets such as `success=, value := f()`.
    optional('='),
    repeat(seq(
      ',',
      field('name', alias($.declaration_identifier, $.identifier)),
      optional('='),
    )),
    field('binding', binding),
    repeat($._declaration_suffix),
  );
}

const PREC = {
  IFX: 1,
  RANGE: 2,
  OR: 3,
  AND: 4,
  BIT_OR: 5,
  BIT_XOR: 6,
  BIT_AND: 7,
  EQUALITY: 8,
  RELATIONAL: 9,
  SHIFT: 10,
  ADDITIVE: 11,
  MULTIPLICATIVE: 12,
  PREFIX: 13,
  POSTFIX: 14,
  CALL: 15,
};

// `x = 1` assigns, it does not declare. Kept separate from the declaration
// operators (`:`, `::`, `:=`) on purpose.
const ASSIGNMENT_OPERATORS = [
  '=',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '<<=',
  '>>=',
  '<<<=',
  '>>>=',
  '&=',
  '|=',
  '^=',
  '&&=',
  '||=',
];

const BINARY_OPERATORS = [
  ['||', PREC.OR],
  ['&&', PREC.AND],
  ['|', PREC.BIT_OR],
  ['^', PREC.BIT_XOR],
  ['&', PREC.BIT_AND],
  ['==', PREC.EQUALITY],
  ['!=', PREC.EQUALITY],
  ['<', PREC.RELATIONAL],
  ['>', PREC.RELATIONAL],
  ['<=', PREC.RELATIONAL],
  ['>=', PREC.RELATIONAL],
  ['<<', PREC.SHIFT],
  ['>>', PREC.SHIFT],
  ['<<<', PREC.SHIFT],
  ['>>>', PREC.SHIFT],
  ['+', PREC.ADDITIVE],
  ['-', PREC.ADDITIVE],
  ['*', PREC.MULTIPLICATIVE],
  ['/', PREC.MULTIPLICATIVE],
  ['%', PREC.MULTIPLICATIVE],
];

module.exports = grammar({
  name: 'jai',

  extras: $ => [/\s/, $.comment],

  word: $ => $.identifier,

  // These are external tokens, not rules: the scanner decides them from the
  // characters that follow a name. They are aliased to `identifier` at every
  // use, so the tree still names them `identifier`.
  externals: $ => [
    $.heredoc,
    $.declaration_identifier,
    $.multi_assignment_identifier,
    $.literal_type_identifier,
  ],

  conflicts: $ => [],

  rules: {
    source_file: $ => seq(
      optional($.module_parameters_statement),
      repeat($._statement),
      optional($._final_statement),
    ),

    // The last statement of a file or block may omit its `;`. It is a separate
    // rule so that no other statement can be followed by an optional
    // terminator, which would make every statement boundary ambiguous.
    _final_statement: $ => $._simple_body,

    // A statement is its body plus an optional terminator. Keeping the
    // semicolon here, and not inside each rule, is what lets `break;`,
    // `x = 1;` and `{ ... }` share one path.
    // A statement either carries a body that ends itself (a block) or one that
    // must be terminated with `;`. Requiring the semicolon on the second kind
    // is what lets `x := 1` and the next statement share one unambiguous path.
    _statement: $ => choice(
      ';',
      seq($._block_body),
      seq($._simple_body, ';'),
    ),

    _block_body: $ => prec(1, choice(
      $.block_declaration,
      $.operator_declaration,
      $.if_statement,
      $.while_statement,
      $.for_statement,
      $.defer_statement,
      $.push_context_statement,
      $.block,
      $.run_statement,
      $.modify_statement,
      $.add_context_statement,
      $.asm_statement,
    )),

    _simple_body: $ => prec(1, choice(
      $.declaration,
      $.multi_assignment,
      $.assignment,
      $.expression_statement,
      $.using_statement,
      $.insert_statement,
      $.assert_statement,
      $.bytes_statement,
      $.through_statement,
      $.placeholder_statement,
      $.import_statement,
      $.load_statement,
      $.library_statement,
      $.scope_marker_statement,
      $.return_statement,
      $.break_statement,
      $.continue_statement,
      $.remove_statement,
      $.backticked_statement,
    )),


    expression_statement: $ => $._expression,

    // ------------------------------------------------------------------ declarations

    // `x := 1`, `x: int = 1`, `x: int`, `N :: 1`, `a, b: float`
    declaration: $ => declaration_rule($, $._declaration_binding),

    // A declaration whose value ends with `}` -- a struct, an enum or a
    // procedure -- ends its statement on its own, so its `;` is optional.
    block_declaration: $ => prec.right(declaration_rule($, $._block_binding)),

    _block_binding: $ => seq(
      field('operator', choice('::', ':=')),
      field('value', $._block_value),
    ),

    _block_value: $ => prec(PREC.POSTFIX + 3, choice(
      $.procedure_literal,
      $.struct_definition,
      $.enum_definition,
    )),

    // `operator + :: (a, b) -> ...`
    operator_declaration: $ => seq(
      'operator',
      field('operator', $.operator_symbol),
      field('binding', $._declaration_binding),
      
    ),

    operator_symbol: _ => token(choice('to', /[+\-*\/%&|^<>=!\[\].~]+/)),

    // Enum members and other value-less declarations: `BANANA;`
    bare_declaration: $ => seq(
      field('name', $.identifier),
      
    ),

    // Exactly one of `:: value`, `:= value`, `: type`, `: type = value`,
    // `: type : constant`, `: = value`. The alternatives are disjoint, so a
    // declaration can never optimistically stop right after the colon.
    _declaration_binding: $ => prec.right(2, choice(
      seq(
        field('operator', choice('::', ':=')),
        field('value', $._value_expression),
      ),
      seq(':', '=', field('value', $._value_expression)),
      seq(
        ':',
        field('type', $._expression),
        optional(seq(
          field('operator', choice('=', ':')),
          field('value', $._value_expression),
        )),
      ),
    )),

    _declaration_prefix: $ => $._modifier,
    _declaration_suffix: $ => $._modifier,

    // Every modifier directive lives here, and only here, so that a modifier
    // token is never the whole right-hand side of two different rules.
    _modifier: $ => choice(
      $.note,
      seq('#align', field('alignment', $._expression)),
      seq('#program_export', optional(field('export_name', $.string))),
      seq('#deprecated', optional(field('message', $.string))),
      seq('#foreign', optional(field('library', $.identifier)), optional(field('foreign_name', $.string))),
      '#cpp_method',
      'inline',
      'no_inline',
      '#no_reset',
      '#no_padding',
      '#no_call',
      '#c_call',
      '#cpp_return_type_is_non_pod',
      '#entry_point',
      '#symmetric',
      '#expand',
      '#no_debug',
      '#no_context',
      $.compile_time_directive,
      '#compiler',
      '#intrinsic',
      '#dump',
      '#no_abc',
      seq('#elsewhere', field('where', $._expression)),
      '#no_aoc',
      '#type_info_none',
      '#type_info_no_size_complaint',
      '#type_info_procedures_are_void_pointers',
    ),

    using_modifier: $ => seq(
      ',',
      field('kind', choice('except', 'only', 'map')),
      field('filter', $.parenthesized_list),
    ),

    // `@PrintLike`, `@deprecated("...")`
    note: $ => seq(
      '@',
      field('name', $.identifier),
      optional(field('arguments', $.parenthesized_list)),
    ),

    // ------------------------------------------------------------------ assignment

    // `x = 1`, `x += 1`. Never a declaration.
    assignment: $ => prec.right(
      PREC.IFX,
      seq(
        field('left', $._expression),
        field('operator', choice(...ASSIGNMENT_OPERATORS)),
        field('right', $._value_expression),
      ),
    ),

    // `a, b = f()`, `success=, value := f()`: storing into existing variables.
    multi_assignment: $ => seq(
      field('name', alias($.multi_assignment_identifier, $.identifier)),
      repeat1(seq(',', field('name', $.identifier))),
      '=',
      field('value', $._expression),
    ),

    // ------------------------------------------------------------------- control flow

    block: $ => seq('{', repeat($._statement), optional($._final_statement), '}'),

    _body: $ => $._statement,

    if_statement: $ => prec.right(PREC.IFX, seq(
      choice('if', '#if'),
      optional('#complete'),
      field('condition', $._expression),
      choice(
        seq(
          '==',
          field('cases', $.case_block),
          optional(seq('else', field('alternative', $._body))),
        ),
        seq(
          optional('then'),
          field('consequence', $._body),
          optional(seq('else', field('alternative', $._body))),
        ),
      ),
    )),

    // `ifx a then b else c`, `#ifx a { ... } else { ... }`
    ifx_expression: $ => prec.right(
      PREC.IFX,
      seq(
        choice('ifx', '#ifx'),
        field('condition', $._expression),
        optional('then'),
        field('consequence', $._body),
        'else',
        field('alternative', $._body),
      ),
    ),

    case_block: $ => seq('{', repeat($.case_clause), '}'),

    case_clause: $ => seq(
      'case',
      optional(field('value', $._expression)),
      ';',
      repeat($._statement),
    ),

    while_statement: $ => seq(
      'while',
      field('condition', $._expression),
      field('body', $._body),
    ),

    // `for 1..7`, `for n: 1..7`, `for < x: a..b`, `for * x: arr`
    _for_modifier: $ => choice(
      '<',
      '*',
      seq('<=', field('reverse_condition', $._expression)),
      seq('*=', field('pointer_condition', $._expression)),
    ),

    for_statement: $ => seq(
      'for',
      optional(seq(':', field('expansion', $.identifier))),
      repeat(seq(optional(','), $._for_modifier)),
      optional(seq(
        field('iterator', alias($.declaration_identifier, $.identifier)),
        optional(seq(',', field('index', alias($.declaration_identifier, $.identifier)))),
        ':',
      )),
      field('iterable', $._expression),
      field('body', $._body),
    ),

    // A context is a name or a dotted path, never a general expression: that
    // keeps `push_context,defer_pop(x) ctx;` unambiguous.
    _context_expression: $ => choice(
      $.identifier,
      seq(field('object', $._context_expression), '.', field('member', $.identifier)),
    ),

    defer_statement: $ => seq('defer', field('body', $._body)),

    // `using Colors;`, `using cream: Ice_Cream;`, `using x := v;`,
    // `using,except(a, b) pos: Vector3;`, `using #as entity: Entity;`
    // `using Colors;`, `using cream: Ice_Cream;`, `using #as entity: Entity;`
    // The imported name carries a binding, so it is spelled with the same
    // scanner token a declaration name uses; a bare namespace does not.
    using_statement: $ => seq(
      'using',
      optional($.using_modifier),
      choice(
        seq(
          optional('#as'),
          field('name', $.declaration_identifier),
          repeat(seq(',', field('name', $.declaration_identifier))),
          field('binding', $._declaration_binding),
        ),
        field('namespace', $._expression),
      ),
    ),

    push_context_statement: $ => seq(
      'push_context',
      optional(seq(',defer_pop', optional($.parenthesized_list))),
      field('context', $._context_expression),
      field('body', $.block),
    ),

    break_statement: $ => seq('break', optional(field('label', $.identifier))),
    continue_statement: $ => seq('continue', optional(field('label', $.identifier))),
    remove_statement: $ => seq('remove', optional(field('target', $._expression))),

    return_statement: $ => seq(
      'return',
      optional(',invoker'),
      optional(seq(
        field('value', $._value_expression),
        repeat(seq(',', field('value', $._value_expression))),
      )),
    ),

    // Macro-generated code can be backticked: `it := 1;`
    backticked_statement: $ => seq('`', $._statement),

    // ------------------------------------------------------------------- directives

    // Jai directives. Each one is its own rule with a literal name, so the
    // lexer never has to guess which directive a `#word` is and no directive
    // node is shared between unrelated positions.
    insert_statement: $ => prec.right(seq(
      '#insert',
      repeat(seq(',', field('modifier', choice('file', 'scope')), optional($.parenthesized_list))),
      field('value', $._expression),
    )),

    run_statement: $ => prec.right(seq(
      '#run',
      repeat(seq(',', field('modifier', choice('host', 'stallable')))),
      optional(field('returns', $.return_type)),
      choice(field('body', $.block), field('value', $._expression)),
    )),

    assert_statement: $ => prec.right(seq(
      '#assert',
      field('condition', $._expression),
      optional(seq(',', field('message', $._expression))),
    )),

    bytes_statement: $ => seq('#bytes', field('value', $._expression)),

    through_statement: _ => '#through',

    modify_statement: $ => prec.right(seq(
      '#modify',
      optional($.parenthesized_list),
      field('body', $.block),
    )),

    add_context_statement: $ => seq('#add_context', field('declaration', $.declaration)),

    placeholder_statement: $ => seq('#placeholder', field('name', $.identifier)),

    import_statement: $ => prec.right(seq(
      '#import',
      repeat(seq(',', field('modifier', choice('file', 'dir', 'unshared')))),
      field('module', $.string),
      optional($.parenthesized_list),
    )),

    load_statement: $ => prec.right(seq(
      '#load',
      repeat(seq(',', field('modifier', choice('sandbox', 'unshared')))),
      field('file', $.string),
      optional($.parenthesized_list),
    )),

    library_statement: $ => seq(
      '#library',
      repeat(seq(',', field('modifier', choice(
        'system',
        'link_always',
        'no_dll',
        'no_static_library',
      )))),
      field('name', $.string),
    ),

    module_parameters_statement: $ => prec.right(seq(
      '#module_parameters',
      optional($.parenthesized_list),
    )),

    scope_marker_statement: _ => choice('#scope_file', '#scope_export', '#scope_module'),

    // Directives that produce a value.
    _expression_directive: $ => choice(
      $.this_directive,
      $.compile_time_directive,
      $.file_directive,
      $.filepath_directive,
      $.line_directive,
      $.location_directive,
      $.caller_location_directive,
      $.caller_code_directive,
      $.procedure_name_directive,
      $.scope_directive,
      $.exists_directive,
      $.type_directive,
      $.code_directive,
      $.bake_directive,
      $.procedure_of_call_directive,
      $.run_statement,
      $.import_statement,
    ),

    this_directive: $ => prec.right(seq('#this', optional($.parenthesized_list))),
    compile_time_directive: _ => '#compile_time',
    file_directive: _ => '#file',
    line_directive: _ => '#line',
    caller_location_directive: _ => '#caller_location',
    caller_code_directive: _ => '#caller_code',
    procedure_name_directive: $ => prec.right(seq('#procedure_name', optional($.parenthesized_list))),
    scope_directive: $ => prec.right(seq(
      token(/#scope_[a-z_]+/),
      optional($.parenthesized_list),
      optional($.parenthesized_list),
    )),
    location_directive: $ => prec.right(seq('#location', optional($.parenthesized_list))),
    filepath_directive: _ => '#filepath',
    exists_directive: $ => seq('#exists', field('value', $._expression)),

    // `#type (...)->...`, `#type,distinct value`, `#type,isa value`
    type_directive: $ => prec.right(seq(
      '#type',
      choice(
        seq(optional(choice(',distinct', ',isa')), field('value', $._expression)),
        seq(
          field('parameters', $.parenthesized_list),
          field('returns', $.return_type),
        ),
      ),
    )),

    code_directive: $ => prec.right(seq(
      '#code',
      optional(choice(',typed', ',null')),
      optional(field('value', choice($.block, $._expression))),
    )),

    bake_directive: $ => seq(
      choice('#bake_constants', '#bake_arguments', '#dynamic_specialize'),
      field('value', $._expression),
    ),

    procedure_of_call_directive: $ => seq('#procedure_of_call', field('value', $._expression)),

    // `#asm { mov rax, 1; }` -- instructions are opaque runs of text.
    asm_statement: $ => seq(
      '#asm',
      optional(seq(field('features', $.identifier), repeat(seq(',', field('features', $.identifier))))),
      '{',
      repeat(choice($.asm_instruction, ';')),
      '}',
    ),

    asm_instruction: _ => token(/[^;{}\n]+/),

    // ---------------------------------------------------------------- expressions

    // A procedure literal owns a block, so it may only appear where a block
    // cannot follow by itself: on the right of a binding or assignment, as a
    // list item, or after `return`. Keeping it out of the general expression
    // grammar makes `if (x) { ... }` unambiguous.
    _value_expression: $ => choice(
      $.procedure_literal,
      $.procedure_prototype,
      $._expression,
    ),

    _expression: $ => choice(
      $._primary_expression,
      $.unary_expression,
      $.pointer_expression,
      $.prefix_dereference_expression,
      $.type_array_expression,
      $.varargs_expression,
      $.binary_expression,
      $.range_expression,
      $.postfix_expression,
      $.ifx_expression,
      $.inline_expression,
      $.cast_expression,
      $.xx_expression,
    ),

    _primary_expression: $ => choice(
      $.identifier,
      $.number,
      $.string,
      $.char_literal,
      $.boolean,
      $.null_literal,
      $.uninitialized_literal,
      $.polymorph_variable,
      $.enum_shorthand,
      $.context_literal,
      $.parenthesized_list,
      $.struct_literal,
      $.array_literal,
      $.lambda_expression,
      $.struct_definition,
      $.enum_definition,
      $._expression_directive,
      $.heredoc,
    ),

    identifier: _ => token(seq(
      /[A-Za-z_]/,
      /[A-Za-z0-9_]*/,
      repeat(seq(/\s*\\\s*/, /[A-Za-z0-9_]+/)),
    )),

    number: _ => token(choice(
      /0[xX][0-9a-fA-F_]+/,
      /0[hH][0-9a-fA-F_]+/,
      /0[bB][01_]+/,
      /0[oO][0-7_]+/,
      /[0-9][0-9_]*\.[0-9][0-9_]*([eE][+-]?[0-9]+)?/,
      /[0-9][0-9_]*\./,
      /[0-9][0-9_]*([eE][+-]?[0-9]+)/,
      /[0-9][0-9_]*/,
      /\.[0-9][0-9_]*([eE][+-]?[0-9]+)?/,
    )),

    string: _ => token(/"(\\.|[^"\\\n])*"/),

    boolean: _ => choice('true', 'false'),

    char_literal: $ => seq('#char', choice($.string, $.number, $.identifier)),

    null_literal: _ => 'null',

    uninitialized_literal: _ => '---',

    context_literal: _ => 'context',

    polymorph_variable: $ => seq('$', field('name', $.identifier)),

    enum_shorthand: $ => seq('.', field('name', $.identifier)),

    // `Vector4.{1, 2, 3, 4}`, `.{x = 1}`, `{...}` in a `case` clause.
    // `Vector4.{1, 2, 3, 4}`, `Foo.Bar.{x = 1}`, `.{x = 1}`
    struct_literal: $ => choice(
      seq(
        field('type', alias($.literal_type_identifier, $.identifier)),
        repeat(seq('.', field('member', $.identifier))),
        '.',
        '{',
        optional($.struct_literal_members),
        '}',
      ),
      seq('.', '{', optional($.struct_literal_members), '}'),
    ),

    struct_literal_members: $ => seq(
      $.struct_literal_member,
      repeat(seq(',', $.struct_literal_member)),
      optional(','),
    ),

    struct_literal_member: $ => choice(
      seq(field('field', $._member_path), '=', field('value', $._expression)),
      $._expression,
    ),

    _member_path: $ => choice(
      $.identifier,
      $.postfix_expression,
      $.enum_shorthand,
    ),

    // `Vector4.[1, 2, 3, 4]`, `.[1]`, `[1]` in a `case` clause.
    // `Vector4.[1, 2, 3, 4]`, `Foo.Bar.[1]`, `.[1]`
    array_literal: $ => choice(
      seq(
        field('type', $.literal_type_identifier),
        repeat(seq('.', field('member', $.identifier))),
        '.',
        '[',
        optional($.array_literal_members),
        ']',
      ),
      seq('.', '[', optional($.array_literal_members), ']'),
    ),

    array_literal_members: $ => seq(
      $._expression,
      repeat(seq(',', $._expression)),
      optional(','),
    ),

    // `() { ... }`, `(x: int) -> int { ... }`, `inline (x: int) { ... }`
    procedure_literal: $ => prec(PREC.POSTFIX + 2, seq(
      field('parameters', $.parenthesized_list),
      optional(field('returns', $.return_type)),
      repeat($._procedure_modifier),
      field('body', $.block),
    )),

    // Foreign and otherwise externally supplied procedures have a signature
    // but no body: e.g. `foo :: (x: s32) -> *void #foreign libc;`.
    procedure_prototype: $ => prec(PREC.POSTFIX + 2, choice(
      seq(
        field('parameters', $.parenthesized_list),
        field('returns', $.return_type),
        repeat($._procedure_modifier),
      ),
      seq(
        field('parameters', $.parenthesized_list),
        repeat1($._procedure_modifier),
      ),
    )),

    // `x => x*2`, `(a, b) => a + b`
    lambda_expression: $ => prec.right(PREC.IFX, choice(
      seq(
        field('parameters', $.parenthesized_list),
        '=>',
        field('body', $._expression),
      ),
      seq(
        field('parameter', $.identifier),
        '=>',
        field('body', $._expression),
      ),
    )),

    parenthesized_list: $ => seq(
      '(',
      optional(seq($._list_item, repeat(seq(',', $._list_item)), optional(','))),
      optional(seq(',,', optional(seq($._list_item, repeat(seq(',', $._list_item)))))),
      ')',
    ),

    // One item of a parenthesised list. A name the scanner saw followed by `:`
    // is a named parameter; anything else is a value or a type.
    _list_item: $ => prec.right(1, choice(
      seq(
        optional('using'),
        optional(choice('$$', '$')),
        field('name', alias($.declaration_identifier, $.identifier)),
        optional(seq(':', field('type', $._expression))),
        optional(seq(choice('=', ':='), field('default', $._expression))),
        optional(seq('/', optional('interface'), field('constraint', $._expression))),
      ),
      field('value', $._expression),
    )),

    // Jai return declarations are comma-separated and may be named.
    return_type: $ => seq(
      '->',
      $._list_item,
      repeat(seq(',', $._list_item)),
    ),

    _procedure_modifier: $ => $._modifier,

    // `struct`, `struct (T: Type)`, `union (tag: u32 = 0)`
    struct_definition: $ => seq(
      choice('struct', 'union'),
      optional($.parenthesized_list),
      repeat($._aggregate_modifier),
      $.field_block,
    ),

    // `enum`, `enum u32`, `enum_flags u32`, `enum u32 #specified`
    enum_definition: $ => seq(
      choice('enum', 'enum_flags'),
      repeat(choice('#complete', '#specified')),
      optional(field('base_type', $._expression)),
      $.field_block,
    ),

    _aggregate_modifier: $ => $._modifier,

    field_block: $ => seq('{', repeat(seq($._field_member, optional(';'))), '}'),

    _field_member: $ => choice(
      $.declaration,
      $.bare_declaration,
      $.using_member,
      $.as_member,
      $.overlay_member,
      ';',
    ),

    using_member: $ => seq(
      'using',
      optional($.using_modifier),
      optional('#as'),
      field('name', $.identifier),
      optional(seq(':', field('type', $._expression))),
    ),

    // `#as using base: Document;`
    as_member: $ => seq('#as', $.using_member),

    // `#overlay (base) field: *T;`
    overlay_member: $ => seq(
      '#overlay',
      '(',
      field('target', $._expression),
      ')',
      field('declaration', $.declaration),
    ),

    // Types are values in Jai, but these forms only exist in prefix position.
    type_array_expression: $ => prec(PREC.PREFIX, choice(
      seq('[', field('size', $._expression), ']', field('element', $._expression)),
      seq('[', ']', field('element', $._expression)),
      seq('[', '..', ']', field('element', $._expression)),
    )),

    pointer_expression: $ => prec(PREC.PREFIX, seq('*', field('type', $._expression))),

    prefix_dereference_expression: $ => prec(PREC.PREFIX, seq('.*', field('value', $._expression))),

    varargs_expression: $ => prec(PREC.PREFIX, seq('..', field('value', $._expression))),

    unary_expression: $ => prec(PREC.PREFIX, seq(
      field('operator', choice('!', '-', '+', '~')),
      field('value', $._expression),
    )),

    range_expression: $ => prec.left(PREC.RANGE, seq(
      field('start', $._expression),
      '..',
      field('end', $._expression),
    )),

    binary_expression: $ => choice(
      ...BINARY_OPERATORS.map(([operator, precedence]) => prec.left(
        precedence,
        seq(
          field('left', $._expression),
          field('operator', operator),
          field('right', $._expression),
        ),
      )),
    ),

    // Member access, subscripts, `.*` and calls are one left-recursive rule.
    // Four separate copies made the GLR automaton split at every name.
    postfix_expression: $ => prec.left(PREC.POSTFIX, choice(
      seq(field('object', $._expression), '.', field('member', $.identifier)),
      seq(field('object', $._expression), '[', field('index', $._expression), ']'),
      seq(field('object', $._expression), '.*'),
      seq(field('function', $._expression), field('arguments', $.parenthesized_list)),
    )),

    inline_expression: $ => prec(PREC.PREFIX, seq(
      choice('inline', 'no_inline'),
      field('value', $._primary_expression),
    )),

    cast_expression: $ => prec.right(PREC.PREFIX, seq(
      'cast',
      repeat(seq(',', choice('no_check', 'trunc', 'force', 'FORCE'))),
      choice(
        seq('(', field('type', $._expression), ')', field('value', $._expression)),
        seq('(', field('type', $._expression), ',', field('value', $._expression), ')'),
      ),
    )),

    xx_expression: $ => prec.right(PREC.PREFIX, seq('xx', field('value', $._expression))),

    // ---------------------------------------------------------------------- extras

    comment: _ => choice(
      token(seq('//', /[^\n]*/)),
      token(/\/\*[^*]*\*+([^/*][^*]*\*+)*\//),
    ),
  },
});
