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

// Jai allows a backslash continuation inside a name: `long\` newline `name`.
static void consume_identifier(TSLexer *lexer) {
  while (is_identifier_char(lexer->lookahead)) {
    lexer->advance(lexer, false);
  }
  for (;;) {
    if (lexer->lookahead != '\\') return;
    lexer->advance(lexer, false);
    skip_space_inside(lexer);
    if (!is_identifier_char(lexer->lookahead)) return;
    while (is_identifier_char(lexer->lookahead)) {
      lexer->advance(lexer, false);
    }
  }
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
      int32_t next = lexer->lookahead;
      if (next == 0 || next == '\n' || next == '\r' || next == ' ' || next == '\t') {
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

static bool scan_name(TSLexer *lexer, const bool *valid_symbols) {
  bool want_declaration = valid_symbols[DECLARATION_IDENTIFIER];
  bool want_assignment = valid_symbols[MULTI_ASSIGNMENT_IDENTIFIER];
  bool want_literal = valid_symbols[LITERAL_TYPE_IDENTIFIER];
  if (!want_declaration && !want_assignment && !want_literal) return false;

  skip_space(lexer);
  if (!is_identifier_start(lexer->lookahead)) return false;

  consume_identifier(lexer);
  lexer->mark_end(lexer);

  bool saw_comma = false;

  // A discarded output target can be written `success=, value := call()`.
  // Keep the first '=' inside the grammar token boundary, but look through it.
  if (!skip_trivia_inside(lexer)) return false;
  if (lexer->lookahead == '=') {
    lexer->advance(lexer, false);
    if (lexer->lookahead != ',') return false;
  }

  for (;;) {
    if (!skip_trivia_inside(lexer)) return false;

    if (lexer->lookahead == '.') {
      if (!want_literal) return false;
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

    if (lexer->lookahead == ',') {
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

  // Nothing else starts with `#`, so a failed heredoc scan needs no fallback.
  if (lexer->lookahead == '#' && valid_symbols[HEREDOC]) {
    if (!scan_heredoc(lexer)) return false;
    lexer->result_symbol = HEREDOC;
    return true;
  }

  return scan_name(lexer, valid_symbols);
}
