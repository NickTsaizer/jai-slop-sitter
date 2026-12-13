/* eslint-disable no-unused-vars */
/**
 * Jai grammar for tree-sitter.
 *
 * Written from scratch against the Jai sources that ship with the Jai
 * distribution: `how_to/`, `examples/`, `modules/` (in particular the
 * compiler's own pretty-printer, `modules/Program_Print/module.jai`),
 * plus the Jai Community Library wiki. No pre-existing Jai grammar was
 * consulted.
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
function declaration_rule($, binding, suffix) {
  return seq(
    repeat($._declaration_prefix),
    optional(choice('$$', '$')),
    field('name', alias($.declaration_identifier, $.identifier)),
    // Jai permits ignored multi-return targets such as `success=, value := f()`.
    optional('='),
    repeat(seq(
      ',',
      // A later target may reach the parser as a plain identifier: the scanner
      // only claims the first name of the list.
      field('name', choice(
        alias($.declaration_identifier, $.identifier),
        $.identifier,
      )),
      optional('='),
    )),
    field('binding', binding),
    repeat(suffix),
  );
}

// Modifiers that are exactly one keyword. They are shared by `_modifier` and
// by the rules that let a statement or a procedure list repeat them.
const SINGLE_KEYWORD_MODIFIERS = [
  '#cpp_method',
  '#no_reset',
  '#no_padding',
  '#no_call',
  '#cpp_return_type_is_non_pod',
  '#entry_point',
  '#symmetric',
  '#expand',
  '#no_debug',
  '#dump',
  '#no_abc',
  '#type_info_none',
  '#type_info_no_size_complaint',
  '#type_info_procedures_are_void_pointers',
];

// The alternatives of `_modifier`, shared by the rules that have to repeat a
// modifier. Inlining them instead of referencing `_modifier` removes a
// reduce/reduce conflict between a single modifier and the rule that repeats
// it (`#expand #no_debug { ... }`).
function modifier_alternatives($) {
  return [
    $.note,
    seq('#align', field('alignment', $._expression)),
    seq('#program_export', optional(field('export_name', $.string))),
    seq('#deprecated', optional(field('message', $.string))),
    $.foreign_modifier,
    ...SINGLE_KEYWORD_MODIFIERS,
    $.compile_time_directive,
    $.compiler_modifier,
    $.intrinsic_modifier,
    $.elsewhere_modifier,
  ];
}

const PREC = {
  IFX: 1,
  RANGE: 2,
  OR: 3,
  AND: 4,
  EQUALITY: 5,
  RELATIONAL: 6,
  ADDITIVE: 7,
  MULTIPLICATIVE: 8,
  CAST: 9,
  SHIFT: 10,
  PREFIX: 11,
  POSTFIX: 12,
  CALL: 13,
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
  ['|', PREC.SHIFT],
  ['^', PREC.SHIFT],
  ['&', PREC.SHIFT],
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

  extras: $ => [/\s/, $.comment, $._block_comment],

  word: $ => $.identifier,

  // then is a control-flow separator in both if and ifx syntax, not a
  // usable identifier. Reserving it prevents implicit ifx branches from
  // consuming the explicit condition/consequence delimiter as a name.
  reserved: {
    global: _ => ['then'],
  },

  // These are external tokens, not rules: the scanner decides them from the
  // characters that follow a name. They are aliased to `identifier` at every
  // use, so the tree still names them `identifier`.
  externals: $ => [
    $.heredoc,
    $.declaration_identifier,
    $.multi_assignment_identifier,
    $.literal_type_identifier,
    $._range_start_integer,
    $.named_argument_identifier,
    $._case_switch_operator,
    $._block_comment,
  ],

  conflicts: $ => [
    [$.expression_statement, $.struct_literal_member],
    [$._modifier, $._expression_directive],
    [$.type_directive, $._primary_expression],
    [$._primary_expression, $._member_path],
    [$._expression, $._member_path],
    // The comma after a type's first return item either continues the return
    // list or separates parameters of the enclosing list; the token after
    // the comma (`name:` versus a plain type) decides. Keep both forks.
    [$.return_type],
    // A cast operand atom is also a full expression; both forks must
    // survive until an operator or postfix decides between them.
    [$._expression, $._cast_atom],
  ],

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
      $.using_block_statement,
      $.if_statement,
      $.while_statement,
      $.for_statement,
      $._heredoc_assignment_statement,
      $.defer_statement,
      $.push_context_statement,
      $.block,
      $.run_statement,
      $.modify_statement,
      $.scope_marker_statement,
      $.add_context_statement,
      // `#module_parameters` may follow `#import` lines and may own a body.
      $.module_parameters_statement,
      // A local aggregate definition is a statement of its own:
      // `union { _float64: float64; _u64: u64; }` inside a procedure.
      $.struct_definition,
      $.asm_statement,
      $.backticked_statement,
      $.modified_block_statement,
      $.insert_block_statement,
      // `using coords[u]` brings one indexed element into scope and needs no
      // `;` of its own.
      $.using_namespace_statement,
    )),

    _simple_body: $ => prec(1, choice(
      $.declaration,
      $.multi_assignment,
      $.assignment,
      $.expression_statement,
      $.inline_statement,
      $.using_statement,
      $.insert_statement,
      $.assert_statement,
      $.bytes_statement,
      $.through_statement,
      $.placeholder_statement,
      $.import_statement,
      $.load_statement,
      $.library_statement,
      $.return_statement,
      $.break_statement,
      $.continue_statement,
      $.remove_statement,
    )),


    expression_statement: $ => prec.dynamic(10, $._expression),

    inline_statement: $ => seq(
      choice('inline', 'no_inline'),
      $.expression_statement,
    ),

    // ------------------------------------------------------------------ declarations

    // `x := 1`, `x: int = 1`, `x: int`, `N :: 1`, `a, b: float`
    declaration: $ => prec.dynamic(0, prec.right(declaration_rule($, $._declaration_binding, $._declaration_suffix))),

    // A declaration whose value ends with `}` -- a struct, an enum or a
    // procedure -- ends its statement on its own, so its `;` is optional.
    // Trailing modifiers belong to that declaration: `} @NoProfile` and
    // `} #no_padding;` follow the closing brace of the body they describe.
    block_declaration: $ => prec.dynamic(100, prec.right(declaration_rule($, $._block_binding, $._block_suffix))),

    _block_binding: $ => prec(2, choice(
      seq(
        field('operator', choice('::', ':=')),
        field('value', $._block_value),
      ),
      // `Test_Stages: enum_flags u64 { ... }` binds a definition with `:`, and
      // the statement ends on the closing brace just as `::` does.
      seq(
        field('operator', ':'),
        field('value', $.struct_definition),
      ),
      seq(
        field('operator', ':'),
        field('value', $.enum_definition),
      ),
    )),

    _block_value: $ => prec(PREC.POSTFIX + 3, choice(
      $.procedure_literal,
      $.struct_definition,
      $.enum_definition,
      $.run_statement,
      alias($._code_block_directive, $.code_directive),
      $.heredoc,
      $.ifx_expression,
    )),

    // `operator + :: (a, b) -> ...`
    operator_declaration: $ => prec.dynamic(100, prec(2, seq(
      'operator',
      field('operator', $.operator_symbol),
      field('binding', choice(
        seq(
          choice('::', ':='),
          field('value', $.procedure_literal),
        ),
        $._declaration_binding,
      )),
    ))),

    operator_symbol: _ => token(choice('to', /[+\-*\/%&|^<>=!\[\].~]+/)),

    // Enum members and other value-less declarations: `BANANA;`
    bare_declaration: $ => prec(1, seq(
      field('name', $.identifier),
      
    )),

    // Exactly one of `:: value`, `:= value`, `: type`, `: type = value`,
    // `: type : constant`, `: = value`. The alternatives are disjoint, so a
    // declaration can never optimistically stop right after the colon.
    _declaration_binding: $ => prec.right(2, choice(
      seq(
        field('operator', choice('::', ':=')),
        field('value', $._value_expression),
        repeat(seq(',', field('value', $._value_expression))),
      ),
      seq(
        ':', '=',
        field('value', $._value_expression),
        repeat(seq(',', field('value', $._value_expression))),
      ),
      // `Window_Type : : X11.Window` binds a constant of inferred type.
      seq(
        ':', ':',
        field('value', $._value_expression),
        repeat(seq(',', field('value', $._value_expression))),
      ),
      seq(
        ':',
        field('type', choice($.zero_return_c_call_type, $.procedure_type, $._expression)),
        optional(seq(
          field('operator', choice('=', ':')),
          field('value', $._value_expression),
          repeat(seq(',', field('value', $._value_expression))),
        )),
      ),
    )),

    _declaration_prefix: $ => $._modifier,
    // `#no_reset` only ever prefixes its declaration. As a suffix it would
    // steal the modifier from the next declaration after a closing brace:
    // `} #no_reset next: T;` binds to `next`, not to the block before it.
    _declaration_suffix: $ => prec.right(choice(
      $.note,
      '#no_padding',
      seq('#align', field('alignment', $._expression)),
      '#cpp_method',
      $.foreign_modifier,
      $.elsewhere_modifier,
    )),

    // After a block value (`}`), only notes and `#no_padding` may trail.
    // Anything else would steal a following declaration's prefix modifier:
    // `} #expand next :: ...` binds to `next`, not to the block before it.
    _block_suffix: $ => prec.right(choice(
      $.note,
      '#no_padding',
    )),

    // Every modifier directive lives here, and only here, so that a modifier
    // token is never the whole right-hand side of two different rules.
    _modifier: $ => prec.right(choice(...modifier_alternatives($))),

    procedure_modifier: _ => choice(
      'inline', 'no_inline', '#c_call', '#no_context', '#no_aoc', '#no_alias',
    ),

    foreign_modifier: $ => prec.right(seq(
      '#foreign',
      optional(field('library', $.identifier)),
      optional(field('foreign_name', $.string)),
      optional(seq('#deprecated', optional(field('message', $.string)))),
    )),

    // Keep this pair lexical: #deprecated alone remains a regular modifier,
    // while #deprecated #foreign is only valid as a prototype terminator.
    deprecated_foreign_modifier: $ => prec.right(seq(
      token(prec(2, seq('#deprecated', /\s+/, '#foreign'))),
      optional(field('library', $.identifier)),
      optional(field('foreign_name', $.string)),
    )),

    compiler_modifier: $ => prec.right(seq(
      '#compiler',
      optional(field('foreign_name', $.string)),
      optional(seq('#deprecated', optional(field('message', $.string)))),
    )),

    intrinsic_modifier: $ => prec.right(seq(
      '#intrinsic',
      optional(field('intrinsic_name', $.string)),
    )),

    elsewhere_modifier: $ => prec.right(seq(
      '#elsewhere',
      optional(field('where', $._context_expression)),
      optional(field('foreign_name', $.string)),
    )),

    // `using,except(a, b)` filters by type, `using,except .["x", "y"]` by the
    // stored field names, and `using,except SKIP_THESE` by any other value.
    using_namespace_statement: $ => prec.right(2, seq(
      'using',
      field('namespace', $.postfix_expression),
    )),

    using_modifier: $ => seq(
      ',',
      field('kind', choice('except', 'only', 'map')),
      field('filter', $._expression),
    ),

    // `@PrintLike`, `@deprecated("...")`, `@run_on:created(A)`, `@batch_size:4`,
    // `@after:Group_Order.second`. A note carries its value after a colon, the
    // value may be a dotted name, and it may take arguments.
    note: $ => prec.right(seq(
      '@',
      // `@"?FTP Target"` documents a field with a quoted note name.
      field('name', choice($.identifier, $.string)),
      optional(seq(
        ':',
        field('value', choice($.identifier, $.number)),
        repeat(seq('.', field('member', $.identifier))),
      )),
      optional(field('arguments', choice($.parenthesized_list, $.selector_arguments))),
    )),

    // Objective-C selectors carry colons inside the parentheses:
    // `@selector(handleControllerDidConnectNotification:notification:)`.
    selector_arguments: _ => token(seq(
      '(',
      // Selectors that take arguments end with a colon: `a:b:`, `name:`. A
      // selector without one is a plain identifier and takes the other branch.
      /[A-Za-z_][A-Za-z0-9_]*(:[A-Za-z_][A-Za-z0-9_]*)*:/,
      ')',
    )),

    // ------------------------------------------------------------------ assignment

    // `x = 1`, `x += 1`. Never a declaration.
    assignment: $ => prec.dynamic(10, prec.right(
      PREC.IFX + 2,
      seq(
        field('left', $._expression),
        field('operator', choice(...ASSIGNMENT_OPERATORS)),
        field('right', $._value_expression),
      ),
    )),

    // A #string heredoc can terminate an assignment at its closing delimiter
    // without a semicolon, even when another statement follows in the block.
    _heredoc_assignment_statement: $ => prec(PREC.IFX + 3, alias(seq(
      field('left', $._expression),
      field('operator', choice(...ASSIGNMENT_OPERATORS)),
      field('right', $.heredoc),
    ), $.assignment)),

    // `a, b = f()`, `success=, value := f()`: storing into existing variables.
    multi_assignment: $ => choice(
      // A comma-separated target list. A target may be marked as discarded with
      // `=` or `:`, and the list is followed by the assignment operator:
      // `i, j = x, y;`, `success=, value := f();`, `success:, view_matrix = f();`.
      seq(
        field('name', alias($.multi_assignment_identifier, $.identifier)),
        optional(':'),
        repeat1(seq(
          ',',
          field('name', choice($.identifier, $.postfix_expression)),
          optional(':'),
        )),
        '=',
        field('value', $._expression),
        repeat(seq(',', field('value', $._expression))),
      ),
      // Jai also permits arbitrary lvalues and any assignment operator:
      // array[i], array[i + 1] += value; i, j = x, y; and a discarded target
      // whose name is a member path: `success:, new_library.elf = f();`.
      prec.right(PREC.IFX + 1, seq(
        field('target', $._expression),
        optional(':'),
        repeat1(seq(',', field('target', $._expression), optional(':'))),
        field('operator', choice(...ASSIGNMENT_OPERATORS)),
        field('value', $._value_expression),
        repeat(seq(',', field('value', $._value_expression))),
      )),
    ),

    // ------------------------------------------------------------------- control flow

    block: $ => prec.dynamic(50, prec(2, seq('{', repeat($._statement), optional($._final_statement), '}'))),

    _body: $ => $._statement,

    _if_condition: $ => prec.dynamic(100, $._expression),

    if_statement: $ => prec.dynamic(10000, prec.right(PREC.RANGE + 1, seq(
      choice('if', '#if'),
      optional('#complete'),
      field('condition', $._if_condition),
      choice(
        seq(
          $._case_switch_operator,
          field('cases', $.case_block),
          optional(seq('else', field('alternative', $._body))),
        ),
        seq(
          optional('then'),
          field('consequence', $._body),
          optional(seq('else', field('alternative', $._body))),
        ),
      ),
    ))),

    // Keep the explicit-then form separate from the implicit-branch forms.
    // Otherwise a leading unary operator in the consequence can steal the
    // tail of a binary condition before the parser reaches the then token.
    ifx_expression: $ => prec.right(
      PREC.IFX,
      seq(
        choice(token(prec(2, 'ifx')), token(prec(2, '#ifx'))),
        choice(
          // Explicit condition/consequence separator: the condition must
          // consume its complete relational/arithmetic expression.
          seq(
            field('condition', $._ifx_condition),
            'then',
            field('consequence', $._ifx_branch),
            optional(seq('else', field('alternative', $._ifx_branch))),
          ),
          // Legacy implicit branch form: ifx condition value [else fallback].
          // Keep this branch value-leading (identifier/postfix/cast/block).
          // A unary-leading implicit branch would steal the first operator of
          // a relational condition in the explicit-then form.
          seq(
            field('condition', $._expression),
            field('consequence', $._ifx_implicit_branch),
            optional(seq('else', field('alternative', $._ifx_branch))),
          ),
          // The alternative may be provided without a consequence.
          seq(
            field('condition', $._expression),
            'else',
            field('alternative', $._ifx_branch),
          ),
          // A condition-only ifx is also valid.
          field('condition', $._expression),
        ),
      ),
    ),

    // Prefer a complete binary/relational condition in the explicit-then
    // form. The generic expression choice otherwise reduces a primary name
    // before a later operator when an implicit consequence is also possible.
    _ifx_condition: $ => choice(
      // Keep this wrapper below every binary operator (OR..MULTIPLICATIVE),
      // otherwise it reduces the left identifier before the operator can
      // extend the condition.
      prec(PREC.IFX + 1, $.binary_expression),
      $._expression,
    ),

    // ifx branches yield values: expressions or value-producing blocks,
    // not arbitrary statements.
    _ifx_branch: $ => choice(
      $.block,
      $._expression,
    ),

    _ifx_implicit_branch: $ => choice(
      $.block,
      $.cast_expression,
      $._ifx_postfix_expression,
      $._primary_expression,
    ),

    // Unlike the general postfix_expression, this rule cannot start from an
    // arbitrary _expression. That matters after an implicit-ifx condition:
    // otherwise the parser can reinterpret -b as a unary consequence instead
    // of continuing the binary condition a - b > c.
    _ifx_postfix_expression: $ => prec.left(PREC.POSTFIX, seq(
      field('object', $._primary_expression),
      repeat1(choice(
        seq('.', field('member', $.identifier)),
        seq('.', 'operator', field('operator', $.operator_symbol)),
        seq('[', field('index', $._expression), ']'),
        '.*',
        field('arguments', $.parenthesized_list),
      )),
    )),

    case_block: $ => prec(2, seq('{', repeat($.case_clause), '}')),

    case_clause: $ => seq(
      'case',
      optional(field('value', choice(alias($._case_type_pattern, $.type_array_expression), $._expression))),
      ';',
      repeat($._statement),
    ),

    // The SDK uses `[N] *(parameters) -> result` as a case type pattern.
    // Keep this procedure-pointer form local to case patterns instead of
    // widening pointer_expression and introducing conflicts in generic types.
    _case_type_pattern: $ => prec(1, seq(
      '[', field('size', $.number), ']',
      field('element', alias($._case_pointer_procedure_type, $.pointer_expression)),
    )),

    // Narrow case-pattern procedure type. Reuse the public AST node names,
    // but keep the parameter grammar to type-only entries instead of the full
    // declaration-capable parenthesized_list rule.
    _case_pointer_procedure_type: $ => seq(
      '*', field('type', alias($._case_procedure_type, $.procedure_type)),
    ),

    _case_procedure_type: $ => seq(
      alias($._case_parameter_list, $.parenthesized_list),
      alias($._case_return_type, $.return_type),
    ),

    _case_parameter_list: $ => seq(
      '(', optional(seq($._case_type, repeat(seq(',', $._case_type)))), ')',
    ),

    _case_return_type: $ => seq(
      '->', alias($._case_return_list, $.parenthesized_list),
    ),

    _case_return_list: $ => seq('(', field('value', $._case_type), ')'),

    _case_type: $ => prec(1, choice(
      $.pointer_expression,
      $.type_array_expression,
      alias('#Context', $.identifier),
      $.identifier,
      $.number,
    )),

    _while_condition: $ => prec.dynamic(100, choice($.declaration, $._expression)),

    while_statement: $ => seq(
      'while',
      field('condition', $._while_condition),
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
      token(prec(2, 'for')),
      repeat(seq(optional(','), $._for_modifier)),
      optional(seq(':', field('expansion', $.identifier))),
      optional(seq(
        field('iterator', alias(choice($.declaration_identifier, $.quoted_name), $.identifier)),
        optional(seq(',', field('index', alias(choice($.declaration_identifier, $.quoted_name), $.identifier)))),
        ':',
      )),
      field('iterable', $._for_iterable),
      repeat(prec.right(2, seq(field('modifier', choice('#no_abc', '#no_aoc'))))),
      field('body', $._body),
    ),

    // In a `for` header, `a+1..b-1` must stay one iterable. Without a
    // dedicated bound, the prefix `a` can reduce as the iterable and unary
    // `+1..b-1` can be mistaken for the loop body. Give binary bounds higher
    // precedence only in this context; ordinary expression precedence stays
    // unchanged.
    _for_iterable: $ => choice(
      alias($._for_range_expression, $.range_expression),
      $._expression,
    ),

    // The left bound is a normal expression. Once the range operator is
    // seen, parse the right bound with its own arithmetic grammar so end-1
    // stays inside the iterable instead of becoming a unary expression body.
    _for_range_expression: $ => prec(PREC.CALL + 2, seq(
      field('start', $._expression),
      token(prec(2, '..')),
      field('end', $._for_range_bound),
    )),

    _for_range_bound: $ => prec(PREC.CALL + 1, choice(
      alias($._for_range_binary_expression, $.binary_expression),
      alias($._for_range_postfix_expression, $.postfix_expression),
      $.unary_expression,
      $.cast_expression,
      $._primary_expression,
    )),

    // Postfix chains are limited to the range's right bound. This avoids
    // interfering with ordinary non-range iterables while allowing
    // decls.count-1 and get_count()-1.
    _for_range_postfix_expression: $ => prec.left(
      PREC.POSTFIX + PREC.CALL + 1,
      choice(
        seq(field('object', $._for_range_bound), '.', field('member', $.identifier)),
        seq(field('object', $._for_range_bound), '[', field('index', $._expression), ']'),
        seq(field('function', $._for_range_bound), field('arguments', $.parenthesized_list)),
        seq(field('object', $._for_range_bound), '.*'),
      ),
    ),

    _for_range_binary_expression: $ => choice(
      ...BINARY_OPERATORS
        .filter(([operator]) => ['+', '-', '*', '/', '%', '<<', '>>', '<<<', '>>>', '&', '|', '^'].includes(operator))
        .map(([operator, precedence]) => prec.left(
          precedence + PREC.CALL + 1,
          seq(
            field('left', $._for_range_bound),
            field('operator', operator),
            field('right', $._for_range_bound),
          ),
        )),
    ),

    // A context is a name or a dotted path, never a general expression: that
    // keeps `push_context,defer_pop(x) ctx;` unambiguous.
    _context_expression: $ => choice(
      $.identifier,
      seq(field('object', $._context_expression), '.', field('member', $.identifier)),
      seq(field('object', $._context_expression), '.*'),
    ),

    defer_statement: $ => seq(
      'defer',
      optional(seq(',scope', $.parenthesized_list)),
      field('body', $._body),
    ),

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

    // A using declaration whose bound aggregate owns a field block ends
    // without a semicolon, just like a regular block declaration.
    using_block_statement: $ => prec.right(1, choice(
      seq(
        'using',
        optional($.using_modifier),
        optional('#as'),
        field('name', $.declaration_identifier),
        repeat(seq(',', field('name', $.declaration_identifier))),
        field('binding', $._block_binding),
      ),
      // `using enum u16 { ... }` and `using _input: union { ... }` end on the
      // closing brace of the definition, so they need no `;`.
      seq(
        'using',
        optional($.using_modifier),
        choice(
          choice($.struct_definition, $.enum_definition),
          seq(
            optional('#as'),
            field('name', $.declaration_identifier),
            repeat(seq(',', field('name', $.declaration_identifier))),
            ':',
            field('value', choice($.struct_definition, $.enum_definition)),
          ),
        ),
      ),
    )),

    // `push_context ctx { ... }`, `push_context { ... }` with the current
    // context, and the one-line form that only changes the context for the
    // rest of the block: `push_context,defer_pop ctx;`.
    push_context_statement: $ => seq(
      'push_context',
      optional(seq(',defer_pop', optional($.parenthesized_list))),
      choice(
        prec(2, seq(
          field('context', $._push_context_target),
          field('body', $.block),
        )),
        prec(1, field('context', $._push_context_target)),
        prec(2, field('body', $.block)),
      ),
    ),

    // A context path is greedy: in `push_context ctx.* { ... }` the `.*` belongs
    // to the context, it does not start a deref statement.
    _push_context_target: $ => prec.right(2, seq(
      field('name', $.identifier),
      repeat(seq('.', field('member', $.identifier))),
      optional('.*'),
    )),

    break_statement: $ => seq('break', optional(field('label', $.identifier))),
    continue_statement: $ => seq('continue', optional(field('label', $.identifier))),
    remove_statement: $ => seq('remove', optional(field('target', $._expression))),

    return_statement: $ => seq(
      'return',
      optional(',invoker'),
      optional(seq(
        $._return_value,
        repeat(seq(',', $._return_value)),
        // `return true, devices,;` — a trailing comma is allowed.
        optional(','),
      )),
    ),

    // Named result assignments are legal only in return-value lists.
    _return_value: $ => choice(
      seq(
        field('name', $.identifier),
        '=',
        field('value', $._value_expression),
      ),
      field('value', $._value_expression),
    ),

    // Macro-generated code can be backticked: `it := 1;`
    // A block modifier that opens a block: `#no_aoc { ... }`, `#expand { ... }`,
    // `if cond #no_aoc { ... }`.
    modified_block_statement: $ => seq(
      choice($.procedure_modifier, ...SINGLE_KEYWORD_MODIFIERS),
      field('body', $.block),
    ),

    backticked_statement: $ => seq('`', $._statement),

    // ------------------------------------------------------------------- directives

    // Jai directives. Each one is its own rule with a literal name, so the
    // lexer never has to guess which directive a `#word` is and no directive
    // node is shared between unrelated positions.
    // `#insert body`, `#insert,scope(s) body`, and the macro form
    // `#insert -> string { ... }`, which returns generated code as a block.
    _insert_prefix: $ => seq(
      '#insert',
      repeat(choice(
        seq(',', field('modifier', 'file')),
        seq(',', field('modifier', 'scope'), $.parenthesized_list),
      )),
      optional(field('returns', $.procedure_return_type)),
    ),

    insert_statement: $ => choice(
      // Prefer the explicit remapping form over treating its parentheses as
      // an ordinary expression value followed by an unexpected body token.
      prec.right(3, seq(
        $._insert_prefix,
        field('remappings', $.insert_remapping_list),
        field('value', choice($.block, $._expression)),
      )),
      prec.right(seq(
        $._insert_prefix,
        field('value', choice($.block, $._expression)),
      )),
    ),

    // `#insert -> string { ... }` inside a body ends itself like a block, so
    // it is a block statement and needs no `;`. Precedence decides for this
    // rule over the expression form when the block is followed by `;`.
    // `#insert,scope(s) (break=break label, remove={ ... }) body` remaps
    // control-flow and remove operations in the inserted body. Keep the
    // right-hand side narrow: these are statements, not arbitrary expressions.
    insert_remapping_list: $ => prec(2, seq(
      '(',
      seq($.insert_remapping, repeat(seq(',', $.insert_remapping))),
      optional(','),
      ')',
    )),

    // Do not reuse assert_statement here: its optional comma-message would
    // swallow the comma that separates the next remapping entry.
    insert_assert_value: $ => seq(
      '#assert',
      field('condition', $._expression),
    ),

    insert_remapping: $ => seq(
      // The scanner emits NAMED_ARGUMENT_IDENTIFIER for a name followed by `=`.
      field('name', alias(choice($.named_argument_identifier, $.identifier), $.identifier)),
      '=',
      field('value', choice(
        $.block,
        $.break_statement,
        $.continue_statement,
        $.remove_statement,
        $.insert_assert_value,
      )),
    ),

    insert_block_statement: $ => prec.right(2, seq(
      '#insert',
      repeat(choice(
        seq(',', field('modifier', 'file')),
        seq(',', field('modifier', 'scope'), $.parenthesized_list),
      )),
      optional(field('returns', $.procedure_return_type)),
      field('body', $.block),
    )),

    run_statement: $ => prec.right(seq(
      '#run',
      repeat(seq(',', field('modifier', choice('host', 'stallable')))),
      choice(
        // #run may execute an immediately-invoked anonymous procedure:
        // `#run () -> string { ... }()`.
        field('value', $.procedure_literal),
        seq(
          optional(field('returns', $.return_type)),
          choice(field('body', $.block), field('value', $._expression)),
        ),
      ),
    )),

    assert_statement: $ => prec.right(seq(
      '#assert',
      // `#assert,stallable(...)` may stall the thread while the check holds.
      optional(seq(',', field('modifier', 'stallable'))),
      field('condition', $._expression),
      optional(choice(
        seq(',', field('message', $._expression)),
        field('message', $.string),
      )),
    )),

    bytes_statement: $ => seq('#bytes', field('value', $._expression)),

    through_statement: _ => '#through',

    modify_statement: $ => prec.right(seq(
      '#modify',
      optional($.parenthesized_list),
      field('body', $.block),
    )),

    // `#add_context base: T;`, and the delayed form the SDK stores for a
    // later import: `#code #add_context #as using base: Context_Base;`.
    add_context_statement: $ => seq(
      '#add_context',
      optional($._as_using_prefix),
      field('declaration', $.declaration),
    ),

    placeholder_statement: $ => seq('#placeholder', field('name', $.identifier)),

    import_statement: $ => prec.right(seq(
      '#import',
      repeat(seq(',', field('modifier', choice('file', 'dir', 'unshared', 'string')))),
      field('module', choice($.string, $.heredoc)),
      // A module that declares its parameters with `#module_parameters () (...)`
      // is imported with two lists: `#import "Basic"()(MEMORY_DEBUGGER = true);`
      // The second list is still part of the import, not a call of it.
      optional(seq($.parenthesized_list, optional($.parenthesized_list))),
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
      optional($.parenthesized_list),
    )),

    scope_marker_statement: _ => prec.right(seq(
      choice('#scope_file', '#scope_export', '#scope_module'),
      optional(';'),
    )),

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
      $.system_library_directive,
      $.scope_directive,
      $.exists_directive,
      $.type_directive,
      $.code_directive,
      alias($._code_block_directive, $.code_directive),
      $.bake_directive,
      $.procedure_of_call_directive,
      $.insert_statement,
      $.run_statement,
      $.import_statement,
      $.library_statement,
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
    system_library_directive: $ => seq('#system_library', field('library', $.string)),
    filepath_directive: _ => '#filepath',
    exists_directive: $ => seq('#exists', field('value', $._expression)),

    // `#type (...)->...`, `#type,distinct value`, `#type,isa value`
    type_directive: $ => prec.right(seq(
      '#type',
      choice(
        seq(optional(choice(',distinct', ',isa')), field('value', $._expression)),
        seq(
          field('parameters', $.parenthesized_list),
          optional(field('returns', $.procedure_return_type)),
          repeat(choice($.procedure_modifier, $.foreign_modifier, '#cpp_return_type_is_non_pod')),
        ),
      ),
    )),

    code_directive: $ => prec.right(seq(
      '#code',
      optional(choice(',typed', ',null')),
      optional(field('value', choice($.code_declaration, $.code_assignment, $._expression))),
    )),

    // A block-valued #code has the same public AST node but a dedicated path:
    // it can terminate a declaration on its closing brace without allowing a
    // prefix-only code_directive to split the block off as a second node.
    _code_block_directive: $ => prec.dynamic(100, seq(
      '#code',
      optional(choice(',typed', ',null')),
      field('value', $.block),
    )),

    // `#code a := Vector3.{1, 1, 1}` and `#code Banana :: 5`: one name with
    // `:=` or `::`. The general declaration rule would branch the already
    // recursive expression grammar and triple the parser state count.
    code_declaration: $ => seq(
      field('name', alias($.declaration_identifier, $.identifier)),
      field('operator', choice('::', ':=')),
      field('value', $._expression),
    ),

    // The short #code form also permits an assignment expression:
    // `return #code x = (x * 10) + 3495;`. Keep this narrow instead of
    // reusing the general assignment rule, whose recursive lvalue grammar
    // competes with ordinary expressions here.
    code_assignment: $ => prec.right(1, seq(
      field('left', $.identifier),
      field('operator', '='),
      field('right', $._expression),
    )),

    // `#code` may also store a whole directive statement, which the SDK does for
    // a context member added later:
    // `FIRST_ADD_CONTEXT :: #code #add_context #as using base: Context_Base;`
    code_statement: $ => seq('#code', $.add_context_statement),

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
      $.code_statement,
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
      $._range_start_number,
      $.string,
      $.char_literal,
      $.boolean,
      $.null_literal,
      $.uninitialized_literal,
      $.polymorph_variable,
      $.quoted_name,
      $.enum_shorthand,
      $.context_literal,
      alias('#Context', $.identifier),
      $.parenthesized_list,
      $.struct_literal,
      $.array_literal,
      $.lambda_expression,
      $.struct_definition,
      $.enum_definition,
      $._expression_directive,
      $.heredoc,
    ),

    // External scanner separates a decimal integer from a following range.
    _range_start_number: $ => alias($._range_start_integer, $.number),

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

    // A name can be quoted with a backtick when it would otherwise be read as a
    // keyword or as part of generated code: `return \`offset;`, `\`dest[i] = x;`.
    quoted_name: $ => prec(1, seq('`', field('name', $.identifier))),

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
      seq('{', optional($.struct_literal_members), '}'),
    ),

    struct_literal_members: $ => seq(
      $.struct_literal_member,
      repeat(seq(',', $.struct_literal_member)),
      optional(','),
    ),

    struct_literal_member: $ => choice(
      // A member may hold a procedure: `new_entity = (c: ..Any) -> Entity { ... }`.
      prec.dynamic(1, seq(field('field', $._member_path), '=', field('value', choice($.procedure_literal, $._expression)))),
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
      prec.dynamic(1, seq('[', optional($.array_literal_members), ']')),
    ),

    array_literal_members: $ => seq(
      // `Op.[ (n: int) -> int { ... }, ... ]` stores procedures in a table.
      choice($.procedure_literal, $._expression),
      repeat(seq(',', choice($.procedure_literal, $._expression))),
      optional(','),
    ),

    // `() { ... }`, `(x: int) -> int { ... }`, `inline (x: int) { ... }`
    procedure_literal: $ => prec.dynamic(100, prec.right(PREC.POSTFIX + 5, seq(
      optional(choice('inline', 'no_inline')),
      field('parameters', $.parenthesized_list),
      optional(field('returns', $.procedure_return_type)),
      repeat($._procedure_literal_modifier),
      optional($.modify_statement),
      field('body', $.block),
    ))),

    _procedure_literal_modifier: $ => choice(
      $._modifier,
      $._procedure_literal_modifier_sequence,
      // A run of single-keyword modifiers: `#expand #no_debug { ... }`.
      // Higher precedence than the single `_modifier` so that the second
      // keyword shifts into this rule instead of reducing alone.
      prec.right(2, seq(
        choice(...SINGLE_KEYWORD_MODIFIERS),
        repeat1(choice($.procedure_modifier, ...SINGLE_KEYWORD_MODIFIERS)),
      )),
    ),

    // Consecutive procedure modifiers form one grammar unit. Keeping the
    // repetition inside this hidden rule avoids a reduce/reduce ambiguity
    // between successive instances of the same one-token modifier rule.
    _procedure_literal_modifier_sequence: $ => prec.right(2, seq(
      $.procedure_modifier,
      repeat($.procedure_modifier),
    )),

    // Foreign and otherwise externally supplied procedures have a signature
    // but no body: e.g. `foo :: (x: s32) -> *void #foreign libc;`.
    // Must win over the procedure-literal modifier run when a bodyless
    // prototype has a leading modifier before its terminal #elsewhere/#compiler.
    _procedure_prototype_modifier: $ => prec(1, choice(
      $.procedure_modifier,
      '#cpp_method', '#no_reset', '#no_padding', '#no_call',
      '#cpp_return_type_is_non_pod', '#symmetric', '#expand', '#no_debug',
      '#dump', '#no_abc', '#type_info_none', '#type_info_no_size_complaint',
      '#type_info_procedures_are_void_pointers',
    )),

    // A C callback type has a deliberately narrow form. Keeping #c_call
    // terminal here avoids competing with procedure-literal modifier runs.
    c_call_procedure_type: $ => prec(4, seq(
      field('parameters', $.parenthesized_list),
      field('returns', $.return_type),
      field('modifier', '#c_call'),
    )),

    // A foreign prototype may return a callback type as one parenthesized
    // value: -> ((arg: s32) -> void #c_call). Keep this out of the shared
    // procedure_return_type, which is also used by #insert shorthand.
    procedure_prototype_return_type: $ => prec(4, seq(
      '->',
      '(',
      field('target', $.c_call_procedure_type),
      ')',
    )),

    // NVTT uses this exact two-keyword combination before #foreign. Keep
    // the pair intact so the parser does not reduce the first token as a
    // procedure-literal modifier before it sees the mandatory prototype tail.
    procedure_prototype_cpp_modifier_pair: _ => prec.right(3, choice(
      seq('#cpp_method', '#cpp_return_type_is_non_pod'),
      seq('#cpp_return_type_is_non_pod', '#cpp_method'),
    )),

    procedure_prototype: $ => prec.right(PREC.POSTFIX + 3, seq(
      field('parameters', $.parenthesized_list),
      optional(field('returns', choice(
        $.procedure_prototype_return_type,
        $.procedure_return_type,
      ))),
      repeat(choice($.procedure_prototype_cpp_modifier_pair, $._procedure_prototype_modifier)),
      choice(
        // A procedure modifier immediately followed by #elsewhere is the
        // final prototype modifier pair, not a procedure-literal modifier run.
        prec.right(3, seq(
          field('prefix_modifier', $.procedure_modifier),
          field('modifier', $.elsewhere_modifier),
        )),
        field('modifier', choice(
          $.deprecated_foreign_modifier,
          $.foreign_modifier,
          $.compiler_modifier,
          $.intrinsic_modifier,
          $.elsewhere_modifier,
          '#entry_point',
        )),
      ),
      repeat($._procedure_prototype_modifier),
    )),

    // A zero-value C callback return uses an empty tuple before its modifier.
    zero_return_c_call_type: $ => prec(5, seq(
      field('parameters', $.parenthesized_list),
      '->',
      '(',
      ')',
      field('modifier', '#c_call'),
    )),

    procedure_type: $ => prec.right(PREC.POSTFIX + 3, seq(
      field('parameters', $.parenthesized_list),
      choice(
        field('returns', $.return_type),
        seq(
          optional(field('returns', $.return_type)),
          field('modifier', choice($.procedure_modifier, '#cpp_method')),
        ),
      ),
      repeat(choice($.procedure_modifier, '#cpp_method')),
    )),

    // `x => x*2`, `(a, b) => a + b`
    lambda_expression: $ => prec.dynamic(30, prec.right(PREC.IFX + 2, choice(
      seq(
        field('parameters', $.parenthesized_list),
        '=>',
        field('body', $._expression),
      ),
      seq(
        field('parameter', $.identifier),
        '=>',
        field('body', choice($.block, $._expression)),
      ),
    ))),

    parenthesized_list: $ => seq(
      '(',
      optional(seq($._list_item, repeat(seq(',', $._list_item)), optional(','))),
      optional(seq(',,', optional(seq($._list_item, repeat(seq(',', $._list_item)))))),
      ')',
    ),

    // One item of a parenthesised list. A name the scanner saw followed by `:`
    // is a named parameter; anything else is a value or a type.
    _list_item: $ => prec.right(1, choice(
      // A polymorphic parameter may name its constraint after a slash:
      // `$T/MyVectors`, `*$T/Bucket_Array`, `[] *$T/Color_Keyframe`. Without
      // this branch the slash is read as division and the type becomes a
      // binary expression. Dynamic precedence keeps this reading.
      prec.dynamic(100, prec.right(2, seq(
        optional(choice(
          seq('using', optional($.using_modifier)),
          '#discard',
        )),
        optional(choice('$$', '$')),
        field('name', alias(choice($.named_argument_identifier, $.declaration_identifier), $.identifier)),
        ':',
        field('type', choice($.polymorph_variable, $.pointer_expression, $.type_array_expression)),
        '/',
        optional('interface'),
        field('constraint', $._expression),
        optional(seq(choice('=', ':='), field('default', choice($.procedure_literal, $._expression)))),
      ))),
      seq(
        // `(#discard arg: bool, #discard message := "")`
        optional(choice(
          seq('using', optional($.using_modifier)),
          '#discard',
        )),
        optional(choice('$$', '$')),
        field('name', alias(choice($.named_argument_identifier, $.declaration_identifier), $.identifier)),
        optional(seq(':', field('type', choice(prec.dynamic(100, seq('(', $.c_call_procedure_type, ')')), $.c_call_procedure_type, $.procedure_type, $._expression)))),
        // `R: $I/interface T = default` puts the constraint before the default.
        optional(seq('/', optional('interface'), field('constraint', $._expression))),
        // A default may be a procedure with a body:
        // `SLANG_VFS := () -> *void { return null; }`.
        optional(seq(choice('=', ':='), field('default', choice($.procedure_literal, $._expression)))),
      ),
      field('value', choice($.procedure_literal, $._expression)),
    )),

    // Jai return declarations are comma-separated and may be named.
    // A type context may list several returns without parentheses, but only
    // the first may carry a name: `(a) -> bool, Simple_Gamepad`. Named
    // returns after the first need the parenthesised form, because in a
    // parameter list a following `name:` starts the next parameter:
    // `(load: (slot) -> bool, unload: (slot))` is two parameters, and the
    // scanner reports `unload` as a declaration identifier, which a plain
    // expression item cannot take.
    return_type: $ => seq(
      '->',
      $._list_item,
      repeat(seq(',', $._expression)),
    ),

    // One return item, or a comma-separated list of them. A parenthesised
    // group is not a separate tuple rule: `-> (a: int, b: int)` is one item
    // whose value is a parenthesised list, and that path already accepts
    // defaults such as `-> (x: s32, success := true)`.
    procedure_return_type: $ => prec.right(2, seq(
      '->',
      $.procedure_return_item,
      repeat(seq(',', $.procedure_return_item)),
    )),

    // `-> bool, info_log: string` is a list of return items. The scanner reads
    // `bool, info_log:` as a multi-name declaration and reports `bool` as a
    // declaration identifier, so that token is accepted as an unnamed item
    // too. The precedence keeps a `:` after a name inside the return list
    // (`name: #type (a) -> B : C`).
    // A name may also carry a default, as in `-> first: string = "Hello",
    // second: string = "Sailor!"` and `-> app: Xr_App = .{}, success := false`.
    procedure_return_item: $ => choice(
      prec.right(3, seq(
        field('name', alias(choice($.named_argument_identifier, $.declaration_identifier), $.identifier)),
        ':',
        field('type', $._expression),
        optional(seq(
          field('operator', choice('=', ':=')),
          field('default', $._expression),
        )),
      )),
      prec.right(3, seq(
        field('name', alias(choice($.named_argument_identifier, $.declaration_identifier), $.identifier)),
        ':=',
        field('default', $._expression),
      )),
      field('value', choice($._expression, alias($.declaration_identifier, $.identifier))),
    ),

    _procedure_modifier: $ => $._modifier,

    // `struct`, `struct (T: Type)`, `union (tag: u32 = 0)`
    struct_definition: $ => seq(
      choice('struct', 'union'),
      optional($.parenthesized_list),
      repeat($._aggregate_modifier),
      optional($.modify_statement),
      $.field_block,
    ),

    // `enum`, `enum u32`, `enum_flags u32`, `enum u32 #specified`
    enum_definition: $ => seq(
      choice('enum', 'enum_flags'),
      optional(field('base_type', $._expression)),
      repeat(choice('#complete', '#specified')),
      $.field_block,
    ),

    _aggregate_modifier: $ => $._modifier,

    field_block: $ => prec(2, seq('{', repeat(seq($._field_member, optional(';'))), '}')),

    _field_member: $ => prec(3, choice(
      $.declaration,
      $.bare_declaration,
      $.using_member,
      $.as_member,
      $.overlay_member,
      $.struct_definition,
      $.enum_definition,
      $.assignment,
      $.multi_assignment,
      $.if_statement,
      // A struct body may generate members: `#insert #run generate_assignments(...);`
      // and the `#insert -> string { ... }` form that returns them.
      $.insert_statement,
      // A struct body may also check itself: `#assert N > 0 "bad";`.
      $.assert_statement,
      // A struct body may import a module for its own members.
      $.import_statement,
      // A note may sit on its own line after the member it describes:
      // `_gpu: Uploaded_Mesh; @jpkg_ignore`.
      $.note,
      ';',
    )),

    using_member: $ => seq(
      'using',
      optional($.using_modifier),
      optional('#as'),
      $._using_member_body,
    ),

    // `#as using base: Document;` and the short form `#as alias: T;`.
    as_member: $ => seq(
      '#as',
      optional('using'),
      optional($.using_modifier),
      $._using_member_body,
    ),

    _using_member_body: $ => seq(
      field('name', $.identifier),
      optional(seq(':', field('type', $._expression))),
    ),

    // `#as using base: Document;` and `#as alias: T` after a directive
    // target: `#overlay (base) #as alias: T;`, `#add_context #as using base: C;`.
    _as_using_prefix: _ => choice(
      seq('#as', optional('using')),
      'using',
    ),

    // `#overlay (base) field: *T;`, `#overlay (base) using derived: struct {...}`,
    // `#overlay (base) #as alias: Type;`.
    overlay_member: $ => seq(
      '#overlay',
      '(',
      field('target', $._expression),
      ')',
      optional($._as_using_prefix),
      field('declaration', $.declaration),
    ),

    // Types are values in Jai, but these forms only exist in prefix position.
    type_array_expression: $ => prec(PREC.PREFIX, choice(
      seq('[', '..', ']', field('element', $._expression)),
      seq('[', field('size', $._expression), ']', field('element', $._expression)),
      seq('[', ']', field('element', $._expression)),
    )),

    pointer_expression: $ => prec(PREC.PREFIX, seq('*', field('type', $._expression))),

    prefix_dereference_expression: $ => prec(PREC.PREFIX, choice(
      seq('.*', field('value', $._expression)),
      seq('(', '.*', ')', field('value', $._expression)),
    )),

    varargs_expression: $ => prec(PREC.PREFIX, seq('..', field('value', $._expression))),

    unary_expression: $ => prec(PREC.PREFIX, seq(
      field('operator', choice('!', '-', '+', '~', '<<')),
      field('value', $._expression),
    )),

    range_expression: $ => prec.left(PREC.RANGE, seq(
      field('start', $._expression),
      token(prec(2, '..')),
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
      // An operator is a member too: `Basic.operator-`.
      seq(field('object', $._expression), '.', 'operator', field('operator', $.operator_symbol)),
      seq(field('object', $._expression), '.', '(', field('type', $._expression), ')'),
      // A compound literal whose type is a parenthesised expression:
      // `(*u8).[A, B]`, `(*Model).{x = 1}`.
      seq(field('object', $._expression), '.', '[', optional($.array_literal_members), ']'),
      seq(field('object', $._expression), '.', '{', optional($.struct_literal_members), '}'),
      seq(field('object', $._expression), '[', field('index', $._expression), ']'),
      seq(field('object', $._expression), '.*'),
      seq(field('function', $._expression), field('arguments', $.parenthesized_list)),
    )),

    inline_expression: $ => prec(PREC.PREFIX, seq(
      choice('inline', 'no_inline'),
      field('value', $._primary_expression),
    )),

    cast_expression: $ => prec.right(PREC.CAST, seq(
      'cast',
      // `force` ties with the word token, so it needs lexical precedence.
      // `force` never reaches the keyword lexer, so it is lexed together with
      // its comma; a bare word would tie with an ordinary identifier.
      repeat(choice(
        seq(',', choice('no_check', 'trunc')),
        $.force_modifier,
      )),
      choice(
        seq('(', field('type', $._expression), ')', field('value', $._cast_operand)),
        seq('(', field('type', $._expression), ',', field('value', $._expression), ')'),
      ),
    )),

    // `,force` lexed as one token so the bare word cannot tie with an
    // identifier; named so queries can highlight it.
    force_modifier: _ => token(seq(',', 'force')),

    xx_expression: $ => prec.right(PREC.CAST, seq(
      'xx',
      repeat(seq(',', field('modifier', $.identifier))),
      field('value', $._cast_operand),
    )),

    // The operand of a prefix cast absorbs shift-group operators
    // (`<<`, `>>`, `<<<`, `>>>`, `^`, `|`) but not `&`, `*`, `+`:
    // `cast(u32) x << 8` casts the shifted value, `cast(u32) x & 2`
    // ANDs after the cast. Verified against the compiler.
    _cast_operand: $ => choice(
      alias($._cast_shift, $.binary_expression),
      $._cast_atom,
    ),

    _cast_shift: $ => prec.left(PREC.SHIFT, seq(
      field('left', $._cast_operand),
      field('operator', choice('<<', '>>', '<<<', '>>>', '^', '|')),
      field('right', $._cast_operand),
    )),

    _cast_atom: $ => choice(
      $._primary_expression,
      $.unary_expression,
      $.pointer_expression,
      $.prefix_dereference_expression,
      $.type_array_expression,
      $.varargs_expression,
      prec.dynamic(50, $.postfix_expression),
      $.ifx_expression,
      $.inline_expression,
      $.cast_expression,
      $.xx_expression,
    ),

    // ---------------------------------------------------------------------- extras

    comment: _ => token(seq('//', /[^\n]*/)),
  },
});
