/**
 * External scanner for the Jai grammar.
 *
 * Two tokens need more than a regular expression.
 *
 * `heredoc` is the `#string DELIMITER ... DELIMITER` literal: the body ends at
 * a line that begins with the delimiter picked on the opening line, so the
 * delimiter has to be remembered while scanning.
 *
 * A name can also introduce a binding rather than stand for a value, and what
 * follows the name says which:
 *
 *   `name:` / `name, name :=`   a declaration
 *   `name, name =`              an assignment into several existing names
 *   `name.path.{` / `name.[`    the type of a compound literal
 *
 * The scanner decides this in one pass, because a scanner cannot rewind. It
 * reports the token only when the parser can use it; otherwise the same
 * characters are lexed as an ordinary identifier.
 */

#include "tree_sitter/parser.h"

#include <stdbool.h>
#include <stdint.h>
#include <string.h>

enum TokenType {
  HEREDOC,
  DECLARATION_IDENTIFIER,
  MULTI_ASSIGNMENT_IDENTIFIER,
  LITERAL_TYPE_IDENTIFIER,
  RANGE_START_INTEGER,
  NAMED_ARGUMENT_IDENTIFIER,
  CASE_SWITCH_OPERATOR,
  BLOCK_COMMENT,
};

static bool is_identifier_start(int32_t c) {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '_' ||
         c >= 0x80;
}

static bool is_identifier_char(int32_t c) {
  return is_identifier_start(c) || (c >= '0' && c <= '9');
}

static bool is_space(int32_t c) {
  return c == ' ' || c == '\t' || c == '\n' || c == '\r';
}

// Skipped whitespace is not part of the token.
static void skip_space(TSLexer *lexer) {
  while (is_space(lexer->lookahead)) {
    lexer->advance(lexer, true);
  }
}

// Whitespace past the token end is only looked at, so it may be consumed.
static void skip_space_inside(TSLexer *lexer) {
  while (is_space(lexer->lookahead)) {
    lexer->advance(lexer, false);
  }
}

// Look ahead across comments without including them in the external token.
// Returning false on a non-comment slash lets Tree-sitter retry normal lexing.
static bool skip_trivia_inside(TSLexer *lexer) {
  for (;;) {
    skip_space_inside(lexer);
    if (lexer->lookahead != '/') return true;

    lexer->advance(lexer, false);
    if (lexer->lookahead == '/') {
      while (lexer->lookahead != '\n' && lexer->lookahead != 0) {
        lexer->advance(lexer, false);
      }
      continue;
    }

    if (lexer->lookahead == '*') {
      lexer->advance(lexer, false);
      bool closed = false;
      while (lexer->lookahead != 0) {
        if (lexer->lookahead == '*') {
          lexer->advance(lexer, false);
          if (lexer->lookahead == '/') {
            lexer->advance(lexer, false);
            closed = true;
            break;
          }
        } else {
          lexer->advance(lexer, false);
        }
      }
      if (!closed) return false;
      continue;
    }

    return false;
  }
}

// A statement keyword is never the type of a compound literal: `return .{}`
// returns a shorthand literal, it does not build a literal of type `return`.
// The same holds for `for` in a loop header.
static bool is_statement_keyword(const char *text) {
  return strcmp(text, "for") == 0 || strcmp(text, "return") == 0;
}

// Jai allows a backslash continuation inside a name: `long\` newline `name`.
static bool consume_identifier(TSLexer *lexer) {
  char first[8] = {0};
  unsigned length = 0;
  bool continued = false;

  while (is_identifier_char(lexer->lookahead)) {
    if (length < sizeof(first) - 1) first[length] = (char)lexer->lookahead;
    length++;
    lexer->advance(lexer, false);
  }

  for (;;) {
    if (lexer->lookahead != '\\') break;
    continued = true;
    lexer->advance(lexer, false);
    skip_space_inside(lexer);
    if (!is_identifier_char(lexer->lookahead)) break;
    while (is_identifier_char(lexer->lookahead)) {
      lexer->advance(lexer, false);
    }
  }

  return !continued && is_statement_keyword(first);
}

static bool consume_literal(TSLexer *lexer, const char *text) {
  for (const char *p = text; *p != 0; p++) {
    if (lexer->lookahead != (int32_t)*p) return false;
    lexer->advance(lexer, false);
  }
  return true;
}

// `#string DELIM` followed by lines until a line that begins with DELIM.
static bool scan_heredoc(TSLexer *lexer) {
  if (lexer->lookahead != '#') return false;
  lexer->advance(lexer, false);

  if (!consume_literal(lexer, "string")) return false;

  // Jai supports comma-separated #string options before the delimiter:
  //   #string,cr END
  //   #string,\\% END
  // Consume each option as opaque text up to the separating whitespace.
  while (lexer->lookahead == ',') {
    lexer->advance(lexer, false);

    bool has_option = false;
    while (!is_space(lexer->lookahead) &&
           lexer->lookahead != ',' &&
           lexer->lookahead != 0) {
      lexer->advance(lexer, false);
      has_option = true;
    }

    if (!has_option) return false;
  }

  if (lexer->lookahead != ' ' && lexer->lookahead != '\t' && lexer->lookahead != '\r') {
    return false;
  }

  while (lexer->lookahead == ' ' || lexer->lookahead == '\t' || lexer->lookahead == '\r') {
    lexer->advance(lexer, false);
  }

  char delimiter[128];
  unsigned length = 0;
  while (is_identifier_char(lexer->lookahead)) {
    if (length + 2 >= sizeof(delimiter)) return false;
    delimiter[length++] = (char)lexer->lookahead;
    lexer->advance(lexer, false);
  }
  if (length == 0) return false;
  delimiter[length] = 0;

  // Anything else on the opening line belongs to the heredoc header.
  while (lexer->lookahead != '\n' && lexer->lookahead != 0) {
    lexer->advance(lexer, false);
  }
  if (lexer->lookahead == 0) {
    lexer->mark_end(lexer);
    return true;
  }

  for (;;) {
    lexer->advance(lexer, false);  // the newline that ends the previous line
    while (lexer->lookahead == ' ' || lexer->lookahead == '\t') {
      lexer->advance(lexer, false);
    }

    bool matched = true;
    for (unsigned i = 0; i < length; i++) {
      if (lexer->lookahead != (int32_t)(unsigned char)delimiter[i]) {
        matched = false;
        break;
      }
      lexer->advance(lexer, false);
    }

    if (matched) {
      // The closing delimiter may also carry the punctuation that ends the
      // declaration: `FOOTER :: #string EOF` ... `EOF;`.
      int32_t next = lexer->lookahead;
      if (next == 0 || next == '\n' || next == '\r' || next == ' ' ||
          next == '\t' || next == ';' || next == ',' || next == ')') {
        lexer->mark_end(lexer);
        return true;
      }
    }

    while (lexer->lookahead != '\n' && lexer->lookahead != 0) {
      lexer->advance(lexer, false);
    }
    if (lexer->lookahead == 0) {
      lexer->mark_end(lexer);
      return true;
    }
  }
}

// Jai block comments may be nested. A regular expression cannot model that
// nesting, so this token is consumed by the external scanner.
static bool scan_block_comment(TSLexer *lexer) {
  if (lexer->lookahead != '/') return false;
  lexer->advance(lexer, false);
  if (lexer->lookahead != '*') return false;
  lexer->advance(lexer, false);

  unsigned depth = 1;
  while (depth > 0) {
    if (lexer->lookahead == 0) return false;

    if (lexer->lookahead == '/') {
      lexer->advance(lexer, false);
      if (lexer->lookahead == '*') {
        lexer->advance(lexer, false);
        depth++;
      }
      continue;
    }

    if (lexer->lookahead == '*') {
      lexer->advance(lexer, false);
      if (lexer->lookahead == '/') {
        lexer->advance(lexer, false);
        depth--;
      }
      continue;
    }

    lexer->advance(lexer, false);
  }

  lexer->mark_end(lexer);
  lexer->result_symbol = BLOCK_COMMENT;
  return true;
}

static bool scan_case_switch_operator(TSLexer *lexer) {
  if (lexer->lookahead != '=') return false;
  lexer->advance(lexer, false);
  if (lexer->lookahead != '=') return false;
  lexer->advance(lexer, false);
  lexer->mark_end(lexer);

  // Distinguish Jai's `if value == { case ... }` from a normal equality
  // condition without stealing `==` from expressions such as `if a == b`.
  if (!skip_trivia_inside(lexer) || lexer->lookahead != '{') return false;
  lexer->result_symbol = CASE_SWITCH_OPERATOR;
  return true;
}

static bool scan_range_start_integer(TSLexer *lexer) {
  if (lexer->lookahead < '0' || lexer->lookahead > '9') return false;

  while ((lexer->lookahead >= '0' && lexer->lookahead <= '9') ||
         lexer->lookahead == '_') {
    lexer->advance(lexer, false);
  }
  lexer->mark_end(lexer);

  if (lexer->lookahead != '.') return false;
  lexer->advance(lexer, false);
  if (lexer->lookahead != '.') return false;

  lexer->result_symbol = RANGE_START_INTEGER;
  return true;
}

static bool scan_name(TSLexer *lexer, const bool *valid_symbols) {
  bool want_declaration = valid_symbols[DECLARATION_IDENTIFIER];
  bool want_assignment = valid_symbols[MULTI_ASSIGNMENT_IDENTIFIER];
  bool want_literal = valid_symbols[LITERAL_TYPE_IDENTIFIER];
  bool want_named_argument = valid_symbols[NAMED_ARGUMENT_IDENTIFIER];
  if (!want_declaration && !want_assignment && !want_literal && !want_named_argument) return false;

  skip_space(lexer);
  if (!is_identifier_start(lexer->lookahead)) return false;

  bool is_keyword = consume_identifier(lexer);
  lexer->mark_end(lexer);
  if (is_keyword) return false;

  bool saw_comma = false;
  bool saw_member_path = false;

  // A discarded output target can be written `success=, value := call()`.
  // Keep the first '=' inside the grammar token boundary, but look through it.
  if (!skip_trivia_inside(lexer)) return false;
  if (lexer->lookahead == '=') {
    lexer->advance(lexer, false);
    if (lexer->lookahead != ',') {
      if (!want_named_argument || lexer->lookahead == '=' || lexer->lookahead == '>') return false;
      lexer->result_symbol = NAMED_ARGUMENT_IDENTIFIER;
      return true;
    }
  }

  for (;;) {
    if (!skip_trivia_inside(lexer)) return false;

    if (lexer->lookahead == '.') {
      if (!want_literal) return false;
      // A compound literal is named by one path, never by a comma-separated
      // list: in `using,except .["x", "y"]` the dot belongs to the filter,
      // not to the name before the comma.
      if (saw_comma) return false;
      saw_member_path = true;
      lexer->advance(lexer, false);
      if (!skip_trivia_inside(lexer)) return false;
      if (lexer->lookahead == '{' || lexer->lookahead == '[') {
        lexer->result_symbol = LITERAL_TYPE_IDENTIFIER;
        return true;
      }
      if (!is_identifier_start(lexer->lookahead)) return false;
      consume_identifier(lexer);
      continue;
    }

    // `success:, view_matrix = f()` discards a target with a colon. That colon
    // is a marker rather than a type binding, so the list keeps going.
    if (lexer->lookahead == ':') {
      lexer->advance(lexer, false);
      if (!skip_trivia_inside(lexer)) return false;
      if (lexer->lookahead != ',') {
        // A plain binding: the name ends here and the parser takes the ':'.
        if (!want_declaration) return false;
        lexer->result_symbol = DECLARATION_IDENTIFIER;
        return true;
      }
      saw_comma = true;
      lexer->advance(lexer, false);
      if (!skip_trivia_inside(lexer)) return false;
      if (!is_identifier_start(lexer->lookahead)) return false;
      consume_identifier(lexer);
      if (!skip_trivia_inside(lexer)) return false;
      continue;
    }

    if (lexer->lookahead == ',') {
      if (saw_member_path) return false;
      saw_comma = true;
      lexer->advance(lexer, false);
      if (!skip_trivia_inside(lexer)) return false;
      if (!is_identifier_start(lexer->lookahead)) return false;
      consume_identifier(lexer);
      if (!skip_trivia_inside(lexer)) return false;
      // A target may be explicitly discarded: `ignored=, result := call()`.
      if (lexer->lookahead == '=') {
        lexer->advance(lexer, false);
        if (lexer->lookahead == ',') continue;
        if (lexer->lookahead == '=') return false;
        // `line_info, success= := call()`: the '=' discards a target and the
        // list still ends in a binding, so look for that binding's ':'.
        if (!skip_trivia_inside(lexer)) return false;
        if (lexer->lookahead == ':') continue;
        if (!want_assignment || !saw_comma) return false;
        lexer->result_symbol = MULTI_ASSIGNMENT_IDENTIFIER;
        return true;
      }
      continue;
    }

    break;
  }

  if (!skip_trivia_inside(lexer)) return false;
  if (lexer->lookahead == ':') {
    if (!want_declaration) return false;
    lexer->result_symbol = DECLARATION_IDENTIFIER;
    return true;
  }
  if (lexer->lookahead == '=') {
    if (saw_member_path) return false;
    // A single `name = value` is an assignment; only a name list is a
    // multi-assignment. Subsequent names are ordinary identifier tokens.
    if (!want_assignment || !saw_comma) return false;
    lexer->advance(lexer, false);
    if (lexer->lookahead == '=') return false;  // `==` compares, it does not assign
    lexer->result_symbol = MULTI_ASSIGNMENT_IDENTIFIER;
    return true;
  }

  return false;
}

void *tree_sitter_jai_external_scanner_create(void) {
  return NULL;
}

void tree_sitter_jai_external_scanner_destroy(void *payload) {
  (void)payload;
}

void tree_sitter_jai_external_scanner_reset(void *payload) {
  (void)payload;
}

unsigned tree_sitter_jai_external_scanner_serialize(void *payload, char *buffer) {
  (void)payload;
  (void)buffer;
  return 0;
}

void tree_sitter_jai_external_scanner_deserialize(void *payload, const char *buffer, unsigned length) {
  (void)payload;
  (void)buffer;
  (void)length;
}

bool tree_sitter_jai_external_scanner_scan(void *payload, TSLexer *lexer, const bool *valid_symbols) {
  (void)payload;

  skip_space(lexer);

  if (valid_symbols[BLOCK_COMMENT] && scan_block_comment(lexer)) {
    return true;
  }

  if (valid_symbols[CASE_SWITCH_OPERATOR] && scan_case_switch_operator(lexer)) {
    return true;
  }

  if (valid_symbols[RANGE_START_INTEGER] && scan_range_start_integer(lexer)) {
    return true;
  }


  // Nothing else starts with `#`, so a failed heredoc scan needs no fallback.
  if (lexer->lookahead == '#' && valid_symbols[HEREDOC]) {
    if (!scan_heredoc(lexer)) return false;
    lexer->result_symbol = HEREDOC;
    return true;
  }

  return scan_name(lexer, valid_symbols);
}
