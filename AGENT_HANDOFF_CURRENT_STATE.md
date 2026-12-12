# Handoff: текущее состояние Jai Tree-sitter

**Дата:** 2026-12-08
**Проект:** /home/nick/jai/tree-sitter  
**Ветка:** main  
**Для кого:** следующий coding agent, продолжающий работу над grammar/scanner и покрытием Jai SDK.

> Этот документ — актуальная точка продолжения. Старые документы AGENT_HANDOFF_GRAMMAR_OPTIMIZATION.md и GENERATION_DIAGNOSTIC_REPORT.md описывают более ранние состояния и не должны использоваться вместо текущих метрик ниже.

## 1. Цель работы

Довести грамматику до корректного разбора реального Jai SDK, сохраняя управляемую стоимость tree-sitter generate.

Главный критерий — корректность AST и отсутствие ошибок на реальных исходниках, а не минимальное число конфликтов само по себе. Оптимизация автомата важна, но нельзя удалять валидный синтаксис ради более быстрой генерации.

## 2. Текущее состояние — контрольная точка

| Проверка | Последний результат |
|---|---:|
| Tree-sitter CLI | 0.25.10 |
| Node.js | v26.14.0 |
| GCC | 16.2.1 |
| Tree-sitter corpus | **124/124 проходят** |
| Jai SDK | **703/719 файлов без ERROR/MISSING (97.8%)** |
| Проект Jay (без `.build`) | **184/190 файлов чисто (96.8%); 6 прежних ошибок, регрессий нет** |
| Parser STATE_COUNT | **23 567** |
| Parser LARGE_STATE_COUNT | **17 101** |
| Parser SYMBOL_COUNT | **372** |
| src/parser.c | **91 069 565 bytes** |
| src/scanner.c | **14 333 bytes** |
| grammar.js | **49 392 bytes** |
| src/grammar.json | **214 690 bytes** |
| src/node-types.json | **476 162 bytes** |

Последняя успешная генерация закончилась за **378.61 s**, peak RSS около
11.9 GiB (максимум, измеренный опросом процесса). Относительно предыдущей
версии parser.c уменьшился на 196 485 bytes, STATE_COUNT — на 34.
`/usr/bin/time` в системе отсутствует, поэтому пик RSS измерен через
`resource.getrusage(RUSAGE_CHILDREN)` для дочернего процесса генерации.
Повторная генерация на тех же исходниках дала те же md5 для `src/parser.c`
и `src/node-types.json`: вывод детерминирован.

**Кэш парсера перед сканами.** `tree-sitter parse` держит собранный парсер в
`~/.cache/tree-sitter/lib/jai.so` и пересобирает его только если
`src/parser.c` новее этого файла. Поэтому скан в другом дереве (например, в
`/tmp/jai-base` для базовой линии) подменяет кэш, а следующий скан основного
дерева может молча использовать чужой парсер. Перед каждым сканом:

    touch src/parser.c; rm -f ~/.cache/tree-sitter/lib/jai.so

После этого первый `tree-sitter parse` собирает парсер из текущего дерева.


Последний corpus-прогон:

    Total parses: 122
    successful parses: 122
    failed parses: 0
    success percentage: 100.00%

Последний SDK-прогон:

    parsed=719 failed=21 clean=698
    fixed vs previous checkpoint: how_to/600_insert.jai
    regressions vs previous checkpoint: 0

**Активных процессов** tree-sitter generate/test/parse не было при последней проверке 2026-12-07. Перед новой генерацией проверь это снова.

### Последние диагностические файлы

- /tmp/jai-test-block-forms-final.log — предыдущий полный corpus, 55/55.
- /tmp/jai-sdk-validation-block-forms.txt — предыдущий полный SDK scan, 718 файлов, 153 с ошибками.
- /tmp/jai-sdk-paths-current.txt — список файлов, использованный для SDK scan.
- /tmp/jai-sdk-validation-p1.txt — предыдущий полный SDK scan, 718 файлов, 140 с ошибками.
- /tmp/jai-sdk-validation-1b.txt — предыдущий полный SDK scan, 718 файлов, 138 с ошибками.
- /tmp/jai-sdk-validation-2e.txt — предыдущий полный SDK scan, 718 файлов, 111 с ошибками.
- /tmp/jai-sdk-validation-3.txt — предыдущий полный SDK scan, 718 файлов, 103 с ошибками.
- /tmp/jai-sdk-validation-4.txt — предыдущий полный SDK scan, 718 файлов, 101 с ошибками.
- /tmp/jai-sdk-validation-5b.txt — текущий полный SDK scan, 718 файлов, 101 с ошибками (регрессий нет).
- /tmp/jay-paths.txt — список файлов проекта Jay, 225 файлов.
- /tmp/jay-before.txt — Jay scan до поддержки @notes (162 чистых).
- /tmp/jai-sdk-validation-10e.txt — текущий полный SDK scan, 718 файлов, 86 с ошибками.
- /tmp/jay-10.txt — текущий Jay scan, 190 файлов, 34 с ошибками.
- /tmp/jay-real-paths.txt — 190 файлов Jay без сгенерированных `.build`-фрагментов.
- /tmp/jay-8.txt — текущий Jay scan, 190 файлов, 34 с ошибками.

Предыдущие результаты для сравнения:
- /tmp/jai-sdk-validation-block-forms.txt: 565 чистых из 718.
- /tmp/jai-sdk-validation-expressions.txt: 540 чистых из 718.
- Предшествующий этап: 502 чистых из 718.

Текущий результат — лучший из этих последовательных контрольных точек: 617/718 в SDK
и 171/225 в проекте Jay.

## 3. Git-состояние и изменённые файлы

На момент подготовки документа:

    ## main

Коммит 7b24d7b содержит grammar/scanner/queries/corpus на момент 62/62 и 578/718,
коммит 56df708 — code_declaration (64/64 и 580/718). Изменения Приоритета 2
(return lists) идут следующим коммитом.

В test/ сейчас находятся восемь corpus-файлов:
- test/corpus/code-directive.txt
- test/corpus/compound-features.txt
- test/corpus/directives.txt
- test/corpus/heredoc.txt
- test/corpus/ifx.txt
- test/corpus/notes.txt
- test/corpus/return-lists.txt
- test/corpus/using-overlay-as.txt

Также есть четыре fixture-файла для heredoc в test/fixtures/.

Перед каждой новой серией экспериментов сохраняй snapshot исходников в /tmp, например:

    cd /home/nick/jai
    stamp=$(date -u +%Y%m%dT%H%M%SZ)
    tar -czf "/tmp/jai-tree-sitter-$stamp.tar.gz" \
      --exclude=tree-sitter/.git tree-sitter

## 4. Что уже реализовано

Ниже перечислено текущее состояние, а не план.

### 4.1. External scanner

В src/scanner.c есть внешние токены для:
- heredoc;
- declaration identifier;
- multi-assignment identifier;
- literal type identifier;
- range-start integer;
- named argument identifier;
- case-switch operator;
- nested block comment.

Комментарии /* ... */ обрабатываются внешним scanner, включая вложенность. Heredoc scanner запоминает delimiter и поддерживает опции #string. Scanner также учитывает пробелы/комментарии при lookahead некоторых binding-форм и backslash continuation в именах.

Scanner — часть критического пути корректности. Не переписывай его параллельно с крупными изменениями grammar без отдельной проверки токенизации.

### 4.2. Expression grammar и literals

Уже добавлены/проверены:
- единое left-recursive postfix_expression для member access, вызовов, индексации, dereference и postfix type cast;
- postfix cast вида value.(Type);
- несколько модификаторов у xx: xx,no_check value, xx,Vu,Vv value, xx,Vuu,Rt,Iu value;
- prefix load operator <<value;
- обычный array literal [1, 2, 3] в допустимом контексте;
- procedure literal как значение объявления/присваивания и как аргумент вызова;
- типизированные и shorthand struct/array literals, включая Type.{...}, .{...}, Type.[...], .[...].

Для procedure-return tuple введены отдельные правила procedure_return_type, procedure_return_tuple и procedure_return_item. Это помогает не принимать возвращаемый tuple с телом за вложенный procedure literal. Эту зону всё ещё нужно расширять: реальные named multi-return cases пока не все проходят.

### 4.3. Statements и directives

Уже проверены corpus-тестами:
- block-valued declarations;
- operator overload с телом;
- while с declaration или сложным expression condition;
- for с range/expansion;
- for ... #no_abc #no_aoc { ... };
- несколько procedure modifiers перед телом;
- #insert в expression position и форма ,scope(...);
- #run в качестве block declaration value;
- #module_parameters с двумя parenthesized groups;
- using ... :: enum {...};
- #elsewhere без библиотеки, с библиотекой и с внешним string symbol;
- backticked statements;
- heredoc варианты.

### 4.4. Генерация

В текущем состоянии parser имеет 15 843 states. В одном из промежуточных вариантов число состояний удавалось снизить до примерно 14.7k, но дальнейшее восстановление реального синтаксиса увеличило его до текущего значения. Не считай промежуточный меньший parser эквивалентным по покрытию SDK.

Последняя генерация завершалась успешно. Не делай вывод о её качестве только по exit code: после каждой генерации нужны corpus и SDK checks.

### 4.5. Queries и подсветка

В `queries/` четыре файла, которые объявлены в `tree-sitter.json`:
- `highlights.scm` — ключевые слова, директивы, типы, функции, параметры, поля,
  операторы, литералы. Директивы вида `#insert` — анонимные токены, поэтому
  перечислены точным текстом. Директивы, которые целиком совпадают с узлом
  (`#file`, `#line`, `#caller_code`, `#compiler`, `#through`, `#compile_time`,
  `#filepath`, `#caller_location`), ловятся как узлы: строковый литерал в
  запросе на них не компилируется (`Invalid node type`).
- `locals.scm` — области (block, field_block, procedure_literal, procedure_type,
  for_statement, while_statement), определения (declaration, multi_assignment,
  параметры, iterator/index/expansion, именованные возвраты) и ссылки.
- `folds.scm` — блоки, parenthesized_list, array/struct literals, asm, комментарии.
- `indents.scm` — `@indent.begin` / `@indent.branch` / `@indent.end` / `@indent.auto`
  в словаре nvim-treesitter.

Проверено так:

    tree-sitter query queries/highlights.scm <файл>.jai
    tree-sitter highlight --config-path <конфиг с parser-directories> <файл>.jai
    tree-sitter highlight --check --config-path <тот же конфиг> <файл>.jai

`tree-sitter query` валидирует запросы против таблицы символов текущей грамматики
и показывает захваты на реальном дереве. `--check` сообщает о «non-standard»
захватах (`keyword.conditional`, `keyword.repeat`, `function.call`,
`function.method`, `include`, `character`, `spell`, `local.*`) — это имена
nvim-treesitter, exit code при этом 0.

`tree-sitter highlight` работает только для путей из `parser-directories`
в config.json, а грамматика должна лежать в каталоге вида `tree-sitter-<язык>`.
Если каталог называется иначе или лежит вне этих путей, CLI пишет
`No language found for path`; это ограничение CLI, а не грамматики.

### 4.6. Заметки (@notes)

Документация: https://github.com/Jai-Community/Jai-Community-Library/wiki/Metaprogramming#notes
(в `how_to` заметок нет). По вики заметка — это строка, которая тегирует
`struct`, функцию или член структуры; тегировать statement и параметры нельзя.

Поддержанные формы (все встречаются в `/home/nick/Documents/Jay`):

    tagged :: () {} @PrintLike                 // имя
    sys :: () {} @run_on:begin                 // имя:значение
    on :: () {} @run_on:created(A)             // имя:значение(аргументы)
    f :: () {} @after:Group_Order.second       // составное значение
    g :: () {} @batch_size:4                   // числовое значение
    @run_on:begin @after:create_cameras        // несколько заметок подряд
    main :: () {}

Узел `note` теперь: `'@' name [':' (identifier|number) ('.' identifier)*]
[parenthesized_list]`. Заметки висят в `_modifier`, поэтому работают как
префикс и как суффикс объявления (в т.ч. после `}` — см. block_declaration).
В queries `name`, `value` и `member` уходят в `@attribute`.

Проект Jay — вторая реальная проверка кроме SDK: 225 файлов,
было 162 чистых, стало 171, регрессий 0. Список файлов — /tmp/jay-paths.txt.

### 4.7. Контекст, модификаторы блока и #system_library

- `push_context` без тела (`push_context,defer_pop ctx;`), с телом
  (`push_context ctx { ... }`) и без цели (`push_context { ... }`).
  Путь контекста жадный: `push_context ctx.* { ... }` держит `.*` при контексте.
- `#no_aoc { ... }`, `#expand { ... }`, `#no_debug { ... }` как statement
  (`modified_block_statement`), включая `if cond #no_aoc { ... }`.
- `#system_library "libc"` — value-директива рядом с `#location`/`#type`.
- У параметра ограничение может стоять до default:
  `R: $I/interface T = default`.
- `SINGLE_KEYWORD_MODIFIERS` — общий список однотокенных модификаторов для
  `_modifier` и `modified_block_statement`; перестановка его в `_modifier`
  уменьшила автомат на 770 states.

### 4.8. Discard-метки в списке целей

Две разные синтаксические формы, обе разобраны и покрыты
`test/corpus/discard-targets.txt`:

1. Declaration-список (`:=`/`::`) с меткой `=`:
   `line_info, success= := decode(...)`, `a, b= := g()`,
   `success, tbdv3, complete=, lexer= := parse_yaml(...)`.
   Правится вместе с scanner: `parse --debug` показал, что первое имя уходило
   как `multi_assignment_identifier`; теперь scanner продолжает читать список,
   если маркер ведёт к связке, а в `declaration_rule` имя списка может быть
   и обычным `identifier`.
2. Assignment-список (`=`) с меткой `:`:
   `success:, view_matrix = f();`, `found, state_string:, line = f();`,
   `full_name:, success = f();`, `success:, new_library.elf = f();`
   (цель — member path). В scanner `name:` с запятой — маркер, а не связка;
   в `multi_assignment` цель может нести `:` — и в первом варианте
   (простой список имён), и во втором (произвольные lvalues).

Что осознанно не поддержано: смешивание меток `:` и `=` в одном
`:=`-списке (`a:, b= := g()`). Реальных примеров нет, форма синтетическая;
не добавлять без подтверждённого примера.

`parse --debug` перед правкой scanner обязателен: без него не видно, где
проблема — в токене или в правиле.


### 4.9. Deprecated foreign prototypes

Поддержаны оба порядка модификаторов у foreign prototype:

- `#deprecated #foreign kernel32` — отдельный лексический токен
  `deprecated_foreign_modifier`, чтобы не смешивать его с обычным
  `#deprecated "message"` у процедурных литералов;
- `#foreign libc #deprecated "message"` — завершающий deprecated message
  внутри `foreign_modifier`.

Обычный `#deprecated "Use ..."` у procedure literal сохранён. Покрытие:
`test/corpus/deprecated-prototypes.txt` (4 теста). Исправлен
`modules/Windows.jai`; сравнение с parser.c из HEAD: SDK +1 чистый файл,
0 регрессий; Jay без изменений.

После сборки Neovim parser установлен в `~/.config/nvim/parser/jai.so`
(это фактический runtime candidate) и `~/.local/share/nvim/parser/jai.so`.
Queries синхронизированы в `~/.config/nvim/queries/jai/`; в highlights.scm
добавлен capture для `(deprecated_foreign_modifier)`. Headless Neovim проверка:
Windows.jai без ERROR, highlights query загружается.


### 4.10. `#insert #run` и короткая форма `#insert -> Code`

Добавлены две формы из `how_to/600_insert.jai`:

- `run_statement` допускает `procedure_literal` в качестве value, что покрывает
  немедленный вызов `#insert #run () -> string { ... }()`;
- `code_directive` допускает отдельный `code_assignment` для короткой формы
  `#code x = expression`. Это намеренно узкое правило с identifier слева:
  переиспользование общего `assignment` конфликтовало с обычным expression.

Corpus: `test/corpus/insert-run-procedure.txt` (2 теста). Полный corpus —
122/122. SDK: 698/719 clean, 21 ошибок вместо 22, исправлен
`how_to/600_insert.jai`, регрессий на ранее чистых SDK-файлах нет. Jay:
184/190 clean, все 6 ошибок совпадают с предыдущим baseline.

Neovim parser пересобран через `tree-sitter build` и установлен в:
`~/.config/nvim/parser/jai.so` и `~/.local/share/nvim/parser/jai.so`.
Queries скопированы в `~/.config/nvim/queries/jai/`. Headless Neovim проверил
`600_insert.jai`, `Windows.jai` и probe с обеими новыми формами:
везде `has_error=false`, highlights query загружается.


### 4.11. `#insert` remapping list

Реализованы реальные формы:

- `#insert,scope(body_scope) (remove=#assert(false), break=break slot) body;`
- `#insert,scope(body_scope) (break=break bucket, remove={ ... }) body;`

Ключевые детали реализации:

- `insert_statement` использует отдельную высокоприоритетную ветку с обязательным
  `insert_remapping_list`, а не `optional(...)`: иначе парсер предпочитал
  трактовать скобки как обычное expression value;
- scanner выдаёт `NAMED_ARGUMENT_IDENTIFIER` для ключа перед `=`, поэтому
  `insert_remapping.name` принимает этот токен через alias;
- `assert_statement` имеет optional comma-message, который поглощал запятую
  между remapping entries. Для этого контекста добавлен узкий `insert_assert_value`.

Исправлены все 5 файлов: `Bit_Array.jai`, `Bucket_Array.jai`, `Hash_Table.jai`,
`Xar/module.jai`, `how_to/730_for_expansions.jai`. SDK: 703/719 clean,
16 ошибок вместо 21, 0 регрессий. Jay: 184/190, те же 6 ошибок.
Corpus: `insert-remappings.txt` (2 теста), полный corpus 124/124.

Neovim parser пересобран и установлен в оба runtime-каталога; queries
синхронизированы. Headless Neovim проверил пять SDK-файлов, `600_insert.jai`
и синтетический пример с обоими видами remapping: `has_error=false`,
highlights captures присутствуют.

## 5. Что осталось исправить — приоритеты

Ошибки ниже взяты из последнего полного SDK scan. Числа по токенам — приблизительные группы из диагностического отчёта; один файл может содержать более одного типа ошибки.

### Приоритет 1 — using, #as, #overlay — сделано

Формы подтверждены по SDK и закреплены в `test/corpus/using-overlay-as.txt`
(7 тестов):

- `using,except .["x", "y", "z"] orientation: Quaternion;` — фильтр теперь
  любое выражение, а не только parenthesized list; подтверждены ещё
  `using,except SKIP_THESE`, `using,except Conflicting(A, B)`,
  `using,except #run f(...)`;
- `#overlay (implementation_data) using derived: struct { ... }`;
- `#overlay (parent__raw) #as alias: Type;`;
- `#as talloc: TAlloc;` без `using` (modules/Bindings_Generator/tests/linux.jai);
- `FIRST_ADD_CONTEXT :: #code #add_context #as using base: Context_Base;` —
  через отдельный узел `code_statement` в value-позиции.

Scanner тоже исправлен: тип compound literal — одиночный name path, а не
comma-список, поэтому `using,except .[...]` больше не ловится как
`literal_type_identifier` на слове `using`.

Широкая declaration-форма после #code не включена: прямое подключение $.declaration
в code_directive (экспериментальная ветка также добавляла $.add_context_statement)
раздувает автомат с базовых 15 843 до 42 709–44 334 states, требует 16–18.5 GiB RSS
и даёт parser.c размером 164–171 MB вместо 60 MB.

Вместо неё работает узкое правило `code_declaration` (см. Приоритет 1b).
Экспериментальный широкий вариант лежит в /tmp/grammar-p1-all.js и
/tmp/parser-p1-all.c (STATE_COUNT 44334, 171 469 420 bytes). Не восстанавливай его
и не запускай его генерацию повторно.

Проблемные места:
- how_to/490_browsing_by_module/target.jai: return #code Banana :: 5;
- how_to/630_compiler_get_nodes.jai: code :: #code a := Vector3.{1, 1, 1};

Важно: ошибка SDK scan в how_to/600_insert.jai на строке 104 относится к
#insert #run generate_assignments("floats", N);, а не к этим двум
декларациям внутри #code. Не расширяй исправление на assignment-формы
только из-за этой ошибки. return #code x = ... в том же файле — отдельный
синтаксический случай; возвращайся к нему только если отдельный parse probe
подтвердит проблему.

### Приоритет 1b — ограниченная declaration-позиция внутри #code — сделано

Результат: узел `code_declaration`
(`field('name', alias($.declaration_identifier, $.identifier))`,
`field('operator', choice('::', ':='))`, `field('value', $._expression)`)
добавлен в value-поле `code_directive` рядом с `$.block` и `$._expression`.
Тесты: `test/corpus/code-directive.txt`, две формы (`#code a := ...`,
`return #code Banana :: 5;`).

Цена: 16 101 states (было 15 843), 11 954 large states, parser.c 61 211 984 bytes,
79.38 s, peak RSS 7170 MiB. Эксперимент в отдельной копии /tmp/jai-exp1b дал те же
md5 для parser.c и node-types.json. Оба целевых файла теперь чистые, регрессий 0.

Ниже сохранены ограничения эксперимента: они всё ещё задают границы правила.

Это следующий рекомендуемый шаг перед named multi-return. Нужны только две
подтверждённые формы: одиночный identifier с := или :: и expression справа.
Не подключай обычное правило declaration целиком.

Причина взрыва состояний:
- code_directive уже находится внутри expression grammar:
  _expression_directive → _primary_expression → _expression.
- Обычный declaration ведёт в _declaration_binding, а тот использует
  _value_expression и возвращается к _expression. Внутри этой ветки также
  доступны procedure literal, prototype и специальные code statements.
- Поэтому добавление полной declaration-грамматики внутрь code_directive
  разветвляет уже рекурсивную expression grammar на множестве контекстов.
  Это не просто стоимость одного дополнительного узла.

Начни с отдельного узкого правила — не используй declaration_rule,
_declaration_binding или _value_expression:

    code_declaration: $ => seq(
      field('name', alias($.declaration_identifier, $.identifier)),
      field('operator', choice('::', ':=')),
      field('value', $._expression),
    ),

Добавь $.code_declaration в alternatives поля value у code_directive,
рядом с существующими $.block и $._expression. Сохрани #code,
,typed и ,null без изменений. Это sketch для эксперимента, а не готовый
patch: сначала проверь генерацию и фактическое AST.

Ограничения первого эксперимента:
1. Только одна declaration name; только :: и :=.
2. RHS — $._expression. Не подставляй $._value_expression.
3. Не включай optional declaration prefixes/suffixes, $/$$, multi-name
   declarations, typed bindings и другие варианты обычной declaration.
4. Не включай ; в code_declaration: terminator принадлежит внешнему
   statement/return.
5. Не добавляй $.declaration или $.add_context_statement прямо в
   code_directive. Уже существующий code_statement для
   #code #add_context ... должен остаться отдельным путём через
   _value_expression; не дублируй его.
6. Не добавляй GLR conflicts и dynamic precedence заранее. Сначала проверь
   реальный конфликт на минимальной пробе.

Минимальные corpus cases:

    value :: #code a := Vector3.{1, 1, 1};

    make_code :: () -> Code {
        return #code Banana :: 5;
    }

После этого проверь, что не изменилось поведение обычных форм:
- #code expression и #code,typed expression;
- #code,null;
- #code { ... };
- #code #add_context #as using ... из существующего corpus;
- #code как аргумент вызова и как initializer/return value.

В просмотренных how_to, modules и examples много обычных expression/block
форм #code, но только два указанных случая требуют declaration binding.
Не обобщай правило без новых подтверждённых SDK-примеров. Если позже найдётся
#code с procedure literal справа, добавляй такой RHS отдельным шагом и
измеряй его отдельно; не заменяй $._expression на $._value_expression
автоматически.

Порядок проверки:
1. Сними snapshot и сделай эксперимент в отдельной копии проекта под /tmp,
   чтобы не перезаписать рабочие generated files. Сначала проверь, что нет
   активных tree-sitter процессов.
2. Внеси только code_declaration и два corpus cases. Запусти node --check
   grammar.js и проверку компиляции scanner.
3. Выполни ровно одну tree-sitter generate в копии. Зафиксируй STATE_COUNT,
   LARGE_STATE_COUNT, parser.c bytes, wall time и peak RSS тем же способом,
   что и для baseline.
4. Сравни с baseline: 15 843 states, 11 807 large states, 60 439 761 bytes
   parser.c, 78.71 s и 7141 MiB peak RSS. Для этой узкой правки рабочий
   стоп-порог — около 20 000 states, 9 GiB RSS и 75 MB parser.c. Если
   кандидат выходит за эти пределы или снова растёт кратно, не переносить
   его в рабочую ветку: проверить, не попала ли обычная declaration recursion
   обратно в правило, и попробовать более узкое factoring.
5. Только если размер приемлем: запусти все corpus tests (текущая норма
   62/62), затем parse двух затронутых файлов. Убедись, что оба ERROR исчезли,
   AST содержит отдельный code declaration с правильными name/operator/value,
   а существующий #code #add_context тест не изменился.
6. Затем выполни полный SDK scan по /tmp/jai-sdk-paths-current.txt.
   Baseline — 578/718 чистых; обе целевые ошибки должны исчезнуть, ранее чистые
   файлы не должны получить регрессии. Если число clean не выросло, сравни
   фактические error ranges, а не только общий счётчик.

Если узкое правило всё ещё даёт большой рост, не возвращайся к полной
declaration. Следующий допустимый вариант — выделить отдельный
code_declaration_binding для ::/ := и оставить его RHS на $._expression;
проверить, не создаёт ли лишние ветви alias/token choice для declaration
identifier. Отдельно сравнить, нужен ли видимый узел code_declaration или
его можно безопасно alias-нуть в declaration, не меняя ожидаемую структуру
AST. Это второй эксперимент, а не повод объединять оба дизайна в одну генерацию.

Assignment-форма #code x = expression не входит в эту задачу. Это не
declaration (:=/::), а assignment-подобная форма; добавляй её только
отдельным corpus case после подтверждения конкретной ошибки текущим parser.


### Приоритет 2 — множественные return types и return values — сделано

Результат:
- `procedure_return_item` принимает значение в виде `alias($.declaration_identifier,
  $.identifier)`: scanner читает `bool, info_log:` как multi-name declaration
  и отдаёт `bool` как declaration identifier, теперь этот токен допустим как
  безымянный элемент списка;
- именованный элемент получил `prec.right(3)`, чтобы `:` после имени осталось
  внутри return list (`name: #type (a) -> B : C`);
- узел `procedure_return_tuple` удалён. Он дублировал путь
  `procedure_return_item → parenthesized_list` и давал разную форму AST для
  одинакового синтаксиса: `-> (a: int, b: int)` мог быть и tuple, и item
  с parenthesized_list. Теперь форма одна, а `:=`/`=` defaults внутри скобок
  работают через `_list_item`;
- scanner перестал считать `return` типом compound literal: без этого
  `return .{}, false;` разбирался как `struct_literal` с типом `return`.
  Список statement-keyword расширяем в одном месте: `is_statement_keyword`.

Цена: 16 299 states (было 16 101), parser.c 61 878 792 bytes, 75.88 s, peak RSS
7072 MiB. Corpus 71/71, SDK 607/718, регрессий 0 (проверено против 578/718).

Тесты: `test/corpus/return-lists.txt` (7 кейсов).

Осталось из этой группы (переходит в Приоритет 6): возвращаемый процедурный тип
в двойных скобках — `-> ((unknown0: s32) -> void #c_call) #foreign libc;`
(modules/POSIX/bindings/linux/base.jai).

SDK использует такие сигнатуры:

    -> bool, info_log: string
    -> string, success: bool
    -> int, stride: int
    -> bool, private_key_info: string

Сейчас ошибки часто возникают на первой запятой после bool, string или int. Не заменяй вслепую procedure_return_type на общий return_type: отдельное правило вводилось специально, чтобы не путать tuple-return с procedure literal.

Минимальные новые corpus cases:
- два return values: первый без имени, второй именованный;
- три return values;
- все значения именованные;
- типы с указателями, массивами и procedure type;
- пустой tuple return;
- tuple return в procedure literal и в prototype.

Отдельно проверить многоэлементный return statement:

    return .{}, false;
    return false, "", "";
    if !success return .{}, false;

Сейчас группа ERROR ', false' — одна из крупнейших оставшихся. Нужно понять, ломается ли shorthand struct literal .{}, список return values или их взаимодействие. Не исправлять её одной широкой правкой списка выражений.

### Приоритет 3 — #module_parameters

Текущий rule поддерживает до двух optional parenthesized lists, но реальные объявления могут заканчиваться телом:

    #module_parameters () (Type_Indicator: Type = void) {
        // module body
    }

Проверить варианты:
- одна группа параметров;
- две группы;
- пустая первая и непустая вторая;
- optional block body;
- statement с ; без block body.

Не ломать parse обычных верхнеуровневых declarations после directive.

### Приоритет 4 — #insert с remapping и return type — сделано

Поддержано:
- `#insert -> string { ... }` — optional `field('returns', $.procedure_return_type)`
  и `choice($.block, $._expression)` вместо только `_expression`;
- `#insert` как член struct body (раньше `_field_member` его не содержал):
  `#insert #run generate_assignments("floats", N);`,
  `#insert -> string { ... }` внутри struct. Починены modules/Command_Line.jai
  и modules/Soa.jai, у how_to/600_insert.jai ошибка переехала с 104 на 393.

Ранее не поддерживалось. Исправлено в §4.11: добавлены отдельные
`insert_remapping_list` / `insert_remapping` и `insert_assert_value`; учтён
scanner token `NAMED_ARGUMENT_IDENTIFIER` для имени перед `=`. Все пять
реальных файлов с remapping теперь парсятся чисто.

Цена правки: 16 791 states (+452), parser.c 63 986 575 bytes, 81.97 s, peak RSS
7234 MiB. Corpus 71/71, SDK 617/718, регрессий 0.

Базовая форма, `,scope(...)`, return type, remapping list и remapping values
(`break`, `continue`, `remove`, block, короткий `#assert`) теперь покрыты
отдельными corpus tests и SDK fixtures. См. §4.10–§4.11.

### Приоритет 7 — annotations после procedure body — сделано для суффиксов

`block_declaration` теперь строит `declaration_rule($, $._block_binding)` с
разрешённым суффиксом: `} @NoProfile`, `} @PrintLike` и `} #no_padding;`
прикрепляются к тому же объявлению, а не к следующему. 129 `} @Note` и
60 `} #no_padding` в SDK. Цена: 16 339 states (+40), 62.1 MB, 82.28 s,
peak RSS 7078 MiB. Починены crash_handler.jai, Curl/unix.jai, Curl/windows.jai,
RadixSort.jai, Runtime_Support_Crash_Handler.jai, Wav_File.jai,
dwarf/line_program.jai, macho.jai.

Осталось: `#compile_time`/`#expand`/`#no_debug` как суффикс у procedure
declaration — `integer_for_size :: (...) -> Type, exists: bool = true #compile_time {`
(modules/Atomics.jai:46, Приоритет 5). Нужны ещё тесты перед расширением.

### Приоритет 5 — procedure modifiers и block modifiers

В SDK остаются случаи:
- #expand #no_debug { ... } в procedure declarations;
- #no_aoc { ... } как отдельный block modifier;
- if condition #no_aoc { ... };
- сложные procedure types с #c_call.

Не путай эти контексты:
- procedure_modifier;
- общие _modifier;
- modifier у prototype;
- modifier, который непосредственно открывает block;
- suffix modifier у for.

Текущий for уже имеет специальную поддержку #no_abc и #no_aoc; не расширяй эту же rule общими директивами вроде #expand без отдельного теста. Ранее такой подход создавал conflict между _modifier и for_statement.

### Приоритет 6 — procedure types и #c_call

Реальные проблемные формы:

    _func: (obj: *void, selector: Selector) -> () #c_call;

    __sysv_signal :: (
        __sig: s32,
        __handler: #type (unknown0: s32) -> void #c_call
    ) -> ((unknown0: s32) -> void #c_call) #foreign libc;

Сейчас часть ошибок возникает на #c_call после пустого tuple return или внутри вложенных function pointer types. Добавь изолированные tests для:
- () -> () #c_call;
- () -> void #c_call;
- callback type как parameter;
- callback type как return type;
- nested procedure type с #type;
- nested prototype с #foreign libc.

### Приоритет 7 — annotations после procedure body

SDK использует postfix notes после закрывающей скобки:

    } @NoProfile
    } @PrintLike

Текущий note не покрывает все такие postfix positions. Проверить аннотацию после procedure literal/block и её взаимодействие с statement terminator. Не разрешать notes в произвольной позиции без подтверждения.

### Остальные остаточные случаи

В последнем скане ещё встречались:
- using,except .[...];
- #as и #overlay;
- @NoProfile, @PrintLike;
- #insert -> string;
- отдельные missing semicolons и heredoc adjacency;
- nested procedure signatures;
- отдельные необычные foreign declarations.

Не нужно пытаться закрыть все 101 файл за одну правку. Сгруппируй ошибки по одной языковой конструкции, возьми 2–4 представительных SDK-примера, добавь минимальный corpus, исправь rule, после чего снова проверь весь corpus.

## 6. Точная процедура работы

### Шаг 0. Убедись, что не идёт другая операция

    pgrep -af '[t]ree-sitter (generate|test|parse)' || true
    ps -eo pid,ppid,etime,%cpu,%mem,rss,stat,args | grep '[t]ree-sitter' | head -30

Если процесс есть — определи его владельца и командную строку. Не запускай второй generator/test/SDK parse поверх него. Не используй широкий pkill -f tree-sitter.

### Шаг 1. Сохрани текущую точку

    cd /home/nick/jai/tree-sitter
    stamp=$(date -u +%Y%m%dT%H%M%SZ)
    tar -czf "/tmp/jai-tree-sitter-before-$stamp.tar.gz" --exclude=.git .
    git status --short --branch

Не откатывай изменения пользователя через git checkout, git reset или массовое восстановление файлов.

### Шаг 2. Изучи реальные примеры перед изменением grammar

Ищи форму в локальном SDK:

    rg -n 'нужная_форма' /home/nick/jai/how_to /home/nick/jai/examples /home/nick/jai/modules

Для каждого нового правила создай маленький standalone probe в /tmp или corpus-тест. Проверь AST через:

    tree-sitter parse /tmp/probe.jai

Не исправляй синтаксис по одному ошибочному token range без просмотра surrounding source.

### Шаг 3. Меняй одну концептуальную группу

Не меняй за один эксперимент одновременно:
- expression precedence;
- declaration binding;
- return types;
- statement terminators;
- scanner tokenization;
- conflict list.

Добавь минимальные corpus cases до генерации. Не меняй старые expected trees автоматически до проверки, что полученное дерево действительно корректно.

### Шаг 4. Проверяй синтаксис и scanner

    node --check grammar.js
    cc -std=c11 -Wall -Wextra -Werror -Isrc -fsyntax-only src/scanner.c

После этого проверь отсутствие активной генерации и только потом запускай:

    /usr/bin/time -v -o /tmp/jai-tree-sitter-generate.time \
      tree-sitter generate > /tmp/jai-tree-sitter-generate.log 2>&1
    rc=$?
    cat /tmp/jai-tree-sitter-generate.log
    cat /tmp/jai-tree-sitter-generate.time
    echo "GENERATE_EXIT=$rc"

Если shell работает с set -e, временно отключи его вокруг команды или обработай exit code явно. Не запускай генерацию в цикле. Одна генерация может занимать 70–150 секунд и использовать несколько гигабайт RAM.

### Шаг 5. Запусти полный corpus

    tree-sitter test --rebuild

Норма на текущей точке — **124/124**.

Когда test падает:
1. выясни, есть ли ERROR/MISSING в фактическом дереве;
2. если parse чистый, но ожидаемое дерево устарело — только тогда обновляй точечно;
3. используй tree-sitter test --update --include 'точное имя теста';
4. просмотри diff соответствующего corpus-файла;
5. снова запусти весь corpus.

Не запускай бездумно tree-sitter test --update на всём corpus: он может легализовать реальные синтаксические регрессии.

### Шаг 6. Повтори SDK scan

    tree-sitter parse --quiet --time --paths /tmp/jai-sdk-paths-current.txt \
      > /tmp/jai-sdk-validation-next.txt 2>&1 || true

CLI может завершиться с exit code 0, даже если в деревьях есть ERROR или MISSING. Поэтому считай ошибки по строкам Parse:, а не только по exit code.

Для быстрой сводки:

    from pathlib import Path
    import re

    lines = Path("/tmp/jai-sdk-validation-next.txt").read_text(errors="replace").splitlines()
    parsed = [line for line in lines if "\tParse:" in line]
    failed = [line for line in parsed if re.search(r"ERROR|MISSING", line)]
    print(f"parsed={len(parsed)} failed={len(failed)} clean={len(parsed)-len(failed)}")

Сравни результат с текущим 703/719 (SDK) и 184/190 (Jay). Если число clean выросло, выясни, какие каталоги/файлы улучшились и не появились ли новые регрессии на ранее чистых примерах.

### Шаг 7. Проверь выходные артефакты

После успешной генерации:
- mtime src/parser.c и src/node-types.json должны быть новее grammar.js;
- зафиксируй STATE_COUNT, LARGE_STATE_COUNT, SYMBOL_COUNT;
- зафиксируй размер parser.c;
- git diff --check;
- просмотри git diff --stat и изменения corpus.

Не считай изменённый src/grammar.json доказательством, что parser.c полностью обновлён: генератор может успеть записать grammar JSON до тяжёлого построения таблиц.

## 7. Правила принятия решений

1. **Не удаляй валидную форму Jai** ради снижения числа states.
2. **Не добавляй GLR conflicts наугад.** Сначала используй tree-sitter parse --debug на минимальном примере и выясни, какие две трактовки конкурируют.
3. **Не смешивай AST-only diff и синтаксическую ошибку.** Они требуют разных действий.
4. **Не расширяй общее _expression**, пока не проверил, не создаст ли это новый путь для block/procedure ambiguity.
5. **Не используй глобальный _modifier в каждом месте.** В Jai есть разные контексты modifier: procedure, prototype, loop, aggregate, block.
6. **Проверяй реальный SDK после каждого концептуального изменения.** Успешные 76 corpus cases не означают, что покрыт весь язык.
7. **Сохраняй benchmark и контрольные числа.** Для новой версии сравнивай генерацию и SDK scan на одном и том же списке файлов.
8. Не меняй scanner без отдельных тестов на whitespace, comments, lookahead, mark_end, token boundaries и serialization.

## 8. Контрольная точка 2026-12-09 — for, using filters, #code blocks

### Подтверждённые результаты

- Jai SDK: **712/719** файлов без ERROR/MISSING; 7 проблемных.
- Jay Engine: **187/190** файлов без ERROR/MISSING; 3 проблемных.
- Corpus: **128/128**.
- Новых регрессий относительно предыдущего baseline нет.
- Последнее исправление закрывает modules/Memory/supplementary/candidates.jai: декларация copy_chunk :: #code { } теперь имеет корректный AST и не требует синтетического ;.

Текущие артефакты:
- STATE_COUNT 25 066
- LARGE_STATE_COUNT 18 130
- SYMBOL_COUNT 378
- src/parser.c: 96 912 937 bytes

Логи:
- /tmp/jai-sdk-validation-code-block-binding.txt
- /tmp/jay-validation-code-block-binding.txt

### Исправление #code block

- code_directive для выражений больше не перехватывает блок префиксной веткой.
- _code_block_directive отдельно разбирает #code { ... } и #code,typed { ... }.
- Оба пути alias-ятся в публичный code_directive; AST содержит ровно один узел с полем value: block.
- _block_value включает block-форму, поэтому декларация завершается на закрывающей скобке.
- Проверено на SDK-файле modules/Memory/supplementary/candidates.jai.
- Corpus: test/corpus/code-block-binding.txt.

### Предыдущие исправления — не менять без причины

1. Арифметические границы for:
   - range-specific right bound поддерживает binary/postfix цепочки;
   - обычные postfix iterables остаются корректными.
   - corpus: test/corpus/for-arithmetic-ranges.txt.
2. using filters в параметрах:
   - _list_item принимает using плюс optional using_modifier, а #discard оставлен отдельным вариантом.
   - corpus: test/corpus/using-parameter-filters.txt.

### Neovim

Native parser собран и установлен:
- ~/.local/share/nvim/parser/jai.so
- backup: ~/.local/share/nvim/parser/jai.so.before-code-block-binding-20261209
- SHA256: a6724286dc1102b95cfd6852fff07d092b32d2e52ab35acda9ff9ba29264c16e

nvim --headless подтвердил загрузку Jai parser и queries/jai/highlights.scm.

### Остаток SDK — 7 файлов

1. examples/dll/main.jai — #no_context #elsewhere Helper в прототипах.
2. how_to/027_if_case.jai — сложный процедурный указатель в case type.
3. modules/Android/Toolchain/android_studio.jai — MISSING ; после #string DONE.
4. modules/Android/Toolchain/apk.jai — тот же MISSING ; в копии кода.
5. modules/Basic/Int128.jai — ifx в правой части compound assignment.
6. modules/Compiler/Compiler.jai — prototype #compiler с параметром loc := #caller_location.
7. modules/Subtitles.jai — iterator form for < :utf8_iter last.

### Остаток Jay — 3 файла

1. engine/Jay_ECS/test/test_system_groups_rejected.jai — MISSING ).
2. engine/Jay_ECS/query.jai — ERROR в for-expansion.
3. bin/profiles/ecs-fix-before/query.jai — копия того же ERROR.

### Следующие приоритеты

1. Prototype modifier chains: #no_context #elsewhere Helper, compiler prototypes с #caller_location.
2. ifx в compound assignment и сложный procedure type в case.
3. for < :utf8_iter last.
4. #string DONE в XML initializer (два одинаковых SDK-случая).
5. Jay for-expansion и malformed attribute expression.

Перед следующими изменениями:
- baseline 712/719, 187/190, 128/128;
- одна генерация за раз;
- после каждой концептуальной правки полный corpus и SDK/Jay scans;
- не применять --update до просмотра фактического дерева;
- после генерации собирать ~/.local/share/nvim/parser/jai.so с backup и проверять highlights headless.

## 9. Контрольная точка 2026-12-09 — procedure-pointer case pattern

Эта секция supersedes численные baseline из секции 8.

### Подтверждённые результаты

- Jai SDK: **719/719** файлов без ERROR/MISSING.
- Jay Engine: **187/190** файлов без ERROR/MISSING.
- Corpus: **136/136**.
- Новых регрессий в Jai SDK нет; предыдущие четыре generic-interface ошибки устранены.
- Последний commit: `9dbf721 fix(tree-sitter): parse procedure-pointer case patterns`.
- Предыдущий commit: `73d5f09 fix(tree-sitter): parse Jai control flow and procedure types`.

### Процедурный указатель в case type

- `case_clause` имеет локальный путь `_case_type_pattern` для SDK-синтаксиса `[N] *(parameters) -> result`.
- Специализированные скрытые правила разбирают type-only parameters, не подключая полную declaration-capable грамматику `parenthesized_list`.
- AST сохраняет публичные узлы `type_array_expression`, `pointer_expression`, `procedure_type`, `parenthesized_list`, `return_type`.
- Общие `pointer_expression` и `_expression` не расширялись: это сохраняет корректный разбор `*$T/interface T` в generic parameters.
- `type_array_expression` сначала проверяет `[..]`, чтобы `..` не поглощался как varargs expression с MISSING identifier.
- Corpus: `test/corpus/case-procedure-type-pattern.txt`.

### Метрики текущего parser.c

- STATE_COUNT: 25 142
- LARGE_STATE_COUNT: 18 082
- SYMBOL_COUNT: 392
- `src/parser.c`: 94 955 071 bytes
- Native Neovim parser: 15 481 912 bytes
- `tree-sitter generate`: 231 s; peak RSS около 11.8 GB.

### Neovim

Native parser пересобран, установлен и проверен:
- `~/.local/share/nvim/parser/jai.so`
- backup: `~/.local/share/nvim/parser/jai.so.before-case-type-20261209`
- `nvim --headless` подтвердил загрузку Jai parser и `queries/jai/highlights.scm`.

### Остаток Jay — 3 файла / 2 уникальных случая

1. `engine/Jay_ECS/query.jai` и `bin/profiles/ecs-fix-before/query.jai` — одинаковый ERROR в nested `for` expansion с backtick labels и `#insert` break remapping, около строки 89.
2. `engine/Jay_ECS/test/test_system_groups_rejected.jai` — MISSING `)` в намеренно malformed `@run_on:created(Reject_Component {` negative test. Не расширять грамматику для принятия заведомо некорректного синтаксиса без отдельного обоснования; при подсчёте чистых production-файлов этот negative test можно учитывать отдельно.

### Следующий приоритет

Разобрать nested `for` expansion в `Jay_ECS/query.jai`, сначала сделать минимальный corpus case для пары циклов с backtick labels и `#insert(break = break label, ...)`, затем менять грамматику. Проверить оба одинаковых файла, полный corpus, SDK 719 файлов и Jay 190 файлов. После следующей рабочей версии — commit и обновление Neovim parser с backup.

## 10. Контрольная точка 2026-12-09 — quoted for iterators

Эта секция supersedes численные baseline из секций 8–9.

### Подтверждённые результаты

- Jai SDK: **719/719** файлов без ERROR/MISSING.
- Jay Engine: **189/190** файлов без ERROR/MISSING.
- Corpus: **137/137**.
- Единственный Jay-файл с MISSING — намеренно malformed negative test `engine/Jay_ECS/test/test_system_groups_rejected.jai`.
- `engine/Jay_ECS/query.jai` и его копия в `bin/profiles/ecs-fix-before/query.jai` теперь разбираются без ERROR/MISSING.
- Последний commit: `0f19498 fix(tree-sitter): parse quoted for iterators`.

### Quoted loop variables

- `for_statement` теперь принимает `quoted_name` в позициях iterator и index наряду с `declaration_identifier`.
- Оба варианта по-прежнему alias-ятся в AST как `identifier`.
- Это покрывает вложенные циклы с backtick-именами, expansion range и `#insert` break remapping.
- Corpus: `test/corpus/for-quoted-iterators-insert-remapping.txt`.

### Метрики текущего parser.c

- STATE_COUNT: 25 246
- LARGE_STATE_COUNT: 18 170
- SYMBOL_COUNT: 392
- `src/parser.c`: 95 528 913 bytes
- Native Neovim parser: 15 551 544 bytes
- `tree-sitter generate`: 234.58 s; peak RSS около 11.9 GB.

### Neovim

Native parser пересобран, установлен и проверен:
- `~/.local/share/nvim/parser/jai.so`
- backup: `~/.local/share/nvim/parser/jai.so.before-quoted-iterators-20261209`
- `nvim --headless` подтвердил загрузку Jai parser и `queries/jai/highlights.scm`.

### Оставшийся Jay-файл

`engine/Jay_ECS/test/test_system_groups_rejected.jai` намеренно содержит malformed `@run_on:created(Reject_Component {` без закрывающей `)`. Parser выдаёт MISSING `)`, что соответствует исходнику. Не расширять грамматику для принятия заведомо некорректного синтаксиса; считать это ожидаемым negative-test failure, а не регрессией.

### Следующий шаг

Текущий валидный корпус Jai SDK и Jay Engine разобран. При новых правках сохранять baseline **719/719, 189/190 (1 expected negative), 137/137**. Если потребуется формально закрыть negative test, добавить отдельный corpus test, который явно ожидает ERROR/MISSING для malformed attribute, не меняя production grammar.

## 11. Контрольная точка — Advent of Code добавлен в тестовый банк

Эта секция дополняет baseline из секции 10; грамматика и scanner не менялись.

### Новый банк

- Репозиторий: https://github.com/lungsin/advent-of-code, клонирован в `/home/nick/Documents/advent-of-code`.
- Список файлов: `/tmp/aoc-paths.txt` — 7 `.jai` файлов (`2026/day1`–`day6` и `modules/ring_queue.jai`).
- Результат scan текущим парсером: **7/7 файлов без ERROR/MISSING**. Формы, которые он добавил в corpus раньше (`test/corpus/array-procedures.txt`: процедуры в array literal; `using coords[u]` без `;`), уже в грамматике.

### Восстановление списков файлов банков

Списки в `/tmp` не переживают очистку `/tmp`. Восстанавливать так:

    find /home/nick/jai -name '*.jai' -not -path '/home/nick/jai/tree-sitter/*' | sort > /tmp/jai-sdk-paths-current.txt   # 719; без исключения даёт 723 за счёт test/fixtures
    find /home/nick/Documents/Jay -name '*.jai' -not -path '*/.build/*' | sort > /tmp/jay-real-paths.txt   # 190
    find /home/nick/Documents/advent-of-code -name '*.jai' | sort > /tmp/aoc-paths.txt   # 7

### Подтверждённые результаты (повторный scan)

- Jai SDK: **719/719** файлов без ERROR/MISSING.
- Jay Engine: **189/190** файлов без ERROR/MISSING; единственный нечистый — намеренный negative test `engine/Jay_ECS/test/test_system_groups_rejected.jai`.
- Advent of Code: **7/7** файлов без ERROR/MISSING.
- Corpus: **137/137**.

Baseline для следующих правок: **719/719, 189/190 (1 expected negative), 7/7, 137/137**. При обновлении банка AOC (`git pull` в клоне) пересобирать `/tmp/aoc-paths.txt` и повторять scan вместе с двумя остальными банками.
