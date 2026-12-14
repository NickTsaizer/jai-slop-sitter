// External scanner for the Jai grammar.
//
// Handles what the built-in lexer cannot express:
//   1. Nested block comments:  /* outer /* inner */ still comment */
//   2. Here-strings:           #string DELIM ... DELIM
//   3. Opaque #asm bodies:     balanced braces, strings and comments respected
//   4. String literal contents, so comment-like text inside strings is
//      never claimed by the block-comment scanner.

#include "tree_sitter/parser.h"
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <wctype.h>

enum TokenType {
  BLOCK_COMMENT,
  HERE_STRING_DELIMITER,
  HERE_STRING_BODY,
  HERE_STRING_END,
  ASM_BODY,
  STRING_CONTENT,
  ERROR_SENTINEL,
};

#define MAX_DELIMITER_LENGTH 64

typedef struct {
  uint8_t delimiter_length;
  char delimiter[MAX_DELIMITER_LENGTH];
} Scanner;

static inline void advance(TSLexer *lexer) { lexer->advance(lexer, false); }
static inline void skip(TSLexer *lexer) { lexer->advance(lexer, true); }

static inline bool is_identifier_char(int32_t c) {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
         (c >= '0' && c <= '9') || c == '_';
}

static bool scan_block_comment(TSLexer *lexer) {
  while (iswspace(lexer->lookahead)) skip(lexer);
  if (lexer->lookahead != '/') return false;
  advance(lexer);
  if (lexer->lookahead != '*') return false;
  advance(lexer);

  unsigned depth = 1;
  while (depth > 0) {
    if (lexer->eof(lexer)) break;
    int32_t c = lexer->lookahead;
    advance(lexer);
    if (c == '/' && lexer->lookahead == '*') {
      advance(lexer);
      depth += 1;
    } else if (c == '*' && lexer->lookahead == '/') {
      advance(lexer);
      depth -= 1;
    }
  }

  lexer->result_symbol = BLOCK_COMMENT;
  lexer->mark_end(lexer);
  return true;
}

static bool scan_here_string_delimiter(Scanner *scanner, TSLexer *lexer) {
  while (lexer->lookahead == ' ' || lexer->lookahead == '\t') skip(lexer);

  scanner->delimiter_length = 0;
  while (is_identifier_char(lexer->lookahead)) {
    if (scanner->delimiter_length < MAX_DELIMITER_LENGTH) {
      scanner->delimiter[scanner->delimiter_length++] = (char)lexer->lookahead;
    }
    advance(lexer);
  }

  if (scanner->delimiter_length == 0) return false;
  lexer->result_symbol = HERE_STRING_DELIMITER;
  lexer->mark_end(lexer);
  return true;
}

static bool line_is_end_delimiter(Scanner *scanner, TSLexer *lexer) {
  while (lexer->lookahead == ' ' || lexer->lookahead == '\t') advance(lexer);
  for (uint8_t i = 0; i < scanner->delimiter_length; i++) {
    if (lexer->lookahead != scanner->delimiter[i]) return false;
    advance(lexer);
  }
  return !is_identifier_char(lexer->lookahead);
}

static bool scan_here_string_body(Scanner *scanner, TSLexer *lexer, const bool *valid_symbols) {
  if (scanner->delimiter_length == 0) return false;

  while (lexer->lookahead != '\n') {
    if (lexer->eof(lexer)) return false;
    advance(lexer);
  }
  advance(lexer);

  bool has_content = false;
  for (;;) {
    lexer->mark_end(lexer);
    if (lexer->eof(lexer)) {
      lexer->result_symbol = HERE_STRING_BODY;
      return has_content;
    }
    if (line_is_end_delimiter(scanner, lexer)) {
      if (has_content) {
        lexer->result_symbol = HERE_STRING_BODY;
        return true;
      }
      if (valid_symbols[HERE_STRING_END]) {
        lexer->mark_end(lexer);
        lexer->result_symbol = HERE_STRING_END;
        scanner->delimiter_length = 0;
        return true;
      }
      return false;
    }
    while (lexer->lookahead != '\n') {
      if (lexer->eof(lexer)) {
        lexer->mark_end(lexer);
        lexer->result_symbol = HERE_STRING_BODY;
        return true;
      }
      advance(lexer);
    }
    advance(lexer);
    has_content = true;
  }
}

static bool scan_here_string_end(Scanner *scanner, TSLexer *lexer) {
  if (scanner->delimiter_length == 0) return false;
  while (lexer->lookahead == ' ' || lexer->lookahead == '\t' ||
         lexer->lookahead == '\r' || lexer->lookahead == '\n') {
    skip(lexer);
  }
  for (uint8_t i = 0; i < scanner->delimiter_length; i++) {
    if (lexer->lookahead != scanner->delimiter[i]) return false;
    advance(lexer);
  }
  if (is_identifier_char(lexer->lookahead)) return false;

  scanner->delimiter_length = 0;
  lexer->result_symbol = HERE_STRING_END;
  lexer->mark_end(lexer);
  return true;
}

static bool scan_asm_body(TSLexer *lexer) {
  unsigned depth = 1;
  bool has_content = false;

  for (;;) {
    if (lexer->eof(lexer)) return false;
    int32_t c = lexer->lookahead;

    if (c == '}') {
      if (depth == 1) {
        lexer->mark_end(lexer);
        lexer->result_symbol = ASM_BODY;
        return has_content;
      }
      depth -= 1;
      advance(lexer);
    } else if (c == '{') {
      depth += 1;
      advance(lexer);
    } else if (c == '"') {
      advance(lexer);
      while (!lexer->eof(lexer) && lexer->lookahead != '"' && lexer->lookahead != '\n') {
        if (lexer->lookahead == '\\') advance(lexer);
        if (!lexer->eof(lexer)) advance(lexer);
      }
      if (lexer->lookahead == '"') advance(lexer);
    } else if (c == '/') {
      advance(lexer);
      if (lexer->lookahead == '/') {
        while (!lexer->eof(lexer) && lexer->lookahead != '\n') advance(lexer);
      } else if (lexer->lookahead == '*') {
        advance(lexer);
        unsigned comment_depth = 1;
        while (comment_depth > 0 && !lexer->eof(lexer)) {
          int32_t cc = lexer->lookahead;
          advance(lexer);
          if (cc == '/' && lexer->lookahead == '*') { advance(lexer); comment_depth++; }
          else if (cc == '*' && lexer->lookahead == '/') { advance(lexer); comment_depth--; }
        }
      }
    } else {
      if (!iswspace(c)) has_content = true;
      advance(lexer);
    }
    if (c != '{' && c != '}' && !iswspace(c)) has_content = true;
  }
}

void *tree_sitter_jai_external_scanner_create(void) {
  return calloc(1, sizeof(Scanner));
}

void tree_sitter_jai_external_scanner_destroy(void *payload) {
  free(payload);
}

unsigned tree_sitter_jai_external_scanner_serialize(void *payload, char *buffer) {
  Scanner *scanner = (Scanner *)payload;
  buffer[0] = (char)scanner->delimiter_length;
  memcpy(buffer + 1, scanner->delimiter, scanner->delimiter_length);
  return 1u + scanner->delimiter_length;
}

void tree_sitter_jai_external_scanner_deserialize(void *payload, const char *buffer, unsigned length) {
  Scanner *scanner = (Scanner *)payload;
  scanner->delimiter_length = 0;
  if (length >= 1) {
    scanner->delimiter_length = (uint8_t)buffer[0];
    if (scanner->delimiter_length > MAX_DELIMITER_LENGTH) scanner->delimiter_length = 0;
    if ((unsigned)scanner->delimiter_length + 1 <= length) {
      memcpy(scanner->delimiter, buffer + 1, scanner->delimiter_length);
    } else {
      scanner->delimiter_length = 0;
    }
  }
}

bool tree_sitter_jai_external_scanner_scan(void *payload, TSLexer *lexer, const bool *valid_symbols) {
  Scanner *scanner = (Scanner *)payload;

  if (valid_symbols[ERROR_SENTINEL]) return false;

  if (valid_symbols[STRING_CONTENT]) {
    bool has_content = false;
    while (!lexer->eof(lexer) && lexer->lookahead != '"' &&
           lexer->lookahead != '\\' && lexer->lookahead != '\n') {
      advance(lexer);
      has_content = true;
    }
    if (has_content) {
      lexer->result_symbol = STRING_CONTENT;
      lexer->mark_end(lexer);
      return true;
    }
    return false;
  }

  if (valid_symbols[HERE_STRING_BODY] && scanner->delimiter_length > 0) {
    return scan_here_string_body(scanner, lexer, valid_symbols);
  }
  if (valid_symbols[HERE_STRING_END] && scanner->delimiter_length > 0) {
    return scan_here_string_end(scanner, lexer);
  }
  if (valid_symbols[HERE_STRING_DELIMITER]) {
    return scan_here_string_delimiter(scanner, lexer);
  }
  if (valid_symbols[ASM_BODY]) {
    return scan_asm_body(lexer);
  }
  if (valid_symbols[BLOCK_COMMENT]) {
    return scan_block_comment(lexer);
  }
  return false;
}



