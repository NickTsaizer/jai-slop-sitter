# План обхода оставшихся блокеров грамматики Jai

Документ дополняет AGENT_HANDOFF_CURRENT_STATE.md. Это гипотезы для отдельных экспериментов, а не готовые решения. Не переносить изменения в основную грамматику без corpus-тестов, SDK scan и проверки регрессий.

## Общие ограничения

1. Работать с одной концептуальной группой за эксперимент. Основной worktree не должен содержать незавершённую генерацию.
2. Перед генерацией проверить: pgrep -af '[t]ree-sitter (generate|test|parse)'. Не запускать параллельные generate, test или SDK scan поверх активного процесса.
3. Последние широкие эксперименты с #insert раздували генерацию до примерно 20 GiB RSS и нескольких минут. Не повторять широкие альтернативы с $._expression, $._value_expression, $.block или $.procedure_literal внутри рекурсивных позиций без предварительного обоснования.
4. Для каждой гипотезы сначала сделать минимальный probe и посмотреть tree-sitter parse --debug. Зафиксировать токен конфликта и конкурирующие правила.
5. Изменять grammar в отдельной копии. Записывать STATE_COUNT, LARGE_STATE_COUNT, размер parser.c, время генерации, peak RSS, результат corpus, исправленные SDK-файлы и число регрессий.
6. Не менять scanner ради обхода грамматической неоднозначности. Scanner трогать только после доказательства, что проблема именно в токене или его границах.

## 1. #insert: разделить на три самостоятельные формы

Текущее обобщённое правило объединяет modifiers, необязательный return type и произвольное значение. Для Jai это слишком широко. Разделить синтаксис концептуально на три ветки.

### 1.1. Вставка результата #run

Подтверждённые примеры:

~~~jai
#insert #run generate_assignments("floats", N);

#insert #run () -> string {
    return "x *= x;";
}();
~~~

Не тянуть весь #run в _expression. Рассмотреть специальную ветку _insert_run, принимающую только подтверждённые SDK формы: вызов compile-time функции и procedure literal с последующим вызовом.

Эскиз, не готовая реализация:

~~~js
_insert_run: $ => seq(
  '#run',
  choice(
    $.postfix_expression,
    seq($.procedure_literal, $.parenthesized_list),
  ),
),
~~~

Проверить, не дублирует ли это run_statement и не появляется ли конфликт по #run. Сначала добавить отдельные corpus cases для обоих вариантов.

### 1.2. Краткая форма #insert -> T { ... }

Пример из how_to/600_insert.jai:

~~~jai
#insert -> string {
    return "x *= x;";
}
~~~

Это отдельная форма макроса, которая возвращает строку или Code. Рассмотреть отдельную короткую альтернативу вместо подключения общего procedure_return_type и _expression ко всему insert_statement.

Эскиз:

~~~js
seq(
  '#insert',
  '->',
  field('return_type', $._expression),
  field('body', $.block),
)
~~~

Проверить, можно ли сузить return type до нужных форм и не меняет ли правило обычный #insert value;.

### 1.3. Remapping list

Подтверждённые формы в SDK:

~~~jai
#insert,scope(body_scope)
    (remove=#assert(false), break=break slot) body;

#insert,scope(body_scope)
    (break=break bucket, remove={ ... }) body;

#insert,scope(body_scope)
    (remove={entry.hash=REMOVED_HASH; table.count-=1;}) body;
~~~

Источники: how_to/730_for_expansions.jai, modules/Bit_Array.jai, modules/Bucket_Array.jai, modules/Hash_Table.jai.

Не подключать $._expression, $._value_expression или произвольный $.block к правой части remapping item. Уже измеренные широкие варианты дали 46–48 тысяч states и сотни секунд генерации.

Вместо этого определить минимальное семейство RHS форм по фактическим примерам:
- break = break label;
- remove = #assert(false);
- remove = { ... }, где тело содержит реально используемые SDK statement forms.

Можно попробовать специализированные remapping rules по имени ключа и ограниченный insert_remap_block с отдельным набором statement rules. Не копировать весь _statement/_simple_body внутрь него: это может повторно втянуть рекурсивную грамматику.

Opaque scanner token для всего remapping body — крайний запасной вариант. Он уменьшит AST и подсветку внутреннего кода. Использовать только если специализированная syntax island слишком дорога, явно зафиксировав потерю структуры.

Критерии:
- отдельный corpus test на каждый вид RHS;
- тест с несколькими remapping items и разным порядком ключей;
- проверки обычных #insert body;, #insert,scope(s) body; и #insert #run ...;;
- все пять failing SDK files clean и без регрессий в ранее чистых файлах.

## 2. for i: a+1..b-1: локализовать конфликт до рефакторинга выражений

Проблемные примеры:

~~~jai
for i: sequence_index+1..result_sequences.count-1 {
    ...
}

for i: begin+1..end-1 {
    ...
}

for j: i+1..s.count-1 {
    ...
}
~~~

Текущее for_statement использует field('iterable', $._expression). range_expression также использует $._expression слева и справа, а binary_expression рекурсивно использует тот же nonterminal. Простое повышение static precedence у iterable уже пробовали — оно проблему не решило.

Не начинать с нового глобального prec. Сначала:
1. Создать минимальные probes: a+1..b-1, a..b-1, a+1..b, a..b, a+b..c+d.
2. Запустить parse --debug и определить токен, где parser выбирает не ту ветку: +, .. или начало body.
3. Установить, конкурируют ли range_expression с binary_expression, либо iterable с _body.

Если конфликт создаёт рекурсивный диапазон, проверить локальную для for_statement форму range с endpoint без range operator. Не менять глобальный expression grammar, пока не доказано, что локальной формы недостаточно.

Возможная архитектура — отдельный _for_range_expression и ограниченный endpoint nonterminal, включающий обычную арифметику, member access, subscript и calls, но не сам range_expression. Endpoint нельзя свести к identifier или number: SDK использует, например, result_sequences.count-1.

Полный рефакторинг _expression/binary_expression допустим только после оценки цены в states и проверки других контекстов, где Jai разрешает range expressions.

## 3. #c_call и процедурные типы в return position

Текущая грамматика уже знает procedure_type и #c_call. Не добавлять #c_call глобально в _modifier или _expression.

Реальные формы:

~~~jai
_func: (obj: *void, selector: *void, device: *MTLDevice) -> () #c_call;

__sysv_signal :: (
    __sig: s32,
    __handler: #type (unknown0: s32) -> void #c_call
) -> ((unknown0: s32) -> void #c_call) #foreign libc;
~~~

Для POSIX проблема, вероятно, в том, что часть return rules использует $._expression, а procedure_type намеренно исключён из общего _expression.

Проверить конкретные позиции:
- type после ':' в _list_item;
- type в именованном procedure_return_item;
- parenthesized target в procedure_return_item;
- unnamed return item.

Проверить узкое добавление $.procedure_type рядом с $._expression только в позициях, где ожидается тип. Не заменять все выражения на choice($.procedure_type, $._expression) без проверки: это размножает пути.

Metal диагностировать отдельно. В modules/Metal/Metal.jai есть локальное объявление _func: (...)->() #c_call, затем assignment и вызов. Сверить точный failing range и debug trace: ошибка может быть в declaration/type, а не на имени objc_msgSend.

Также включить в probes сложный type expression из how_to/027_if_case.jai:

~~~jai
case [10] *(**void, [3] [5] Code) -> ([..] #Context);
~~~

Не путать эту ошибку с #assert: failing range из handoff указывает на процедурный type expression в case, а не на assert statement.

## 4. Три модификатора перед обязательным #foreign

Реальный failing pattern из nvtt:

~~~jai
createToksvigMap :: (this: *Surface) -> Surface
    #cpp_method #cpp_return_type_is_non_pod
    #foreign libnvtt "_ZNK4nvtt7Surface16createToksvigMapEf";
~~~

В procedure_literal уже есть отдельная последовательность модификаторов — _procedure_literal_modifier_sequence. В procedure_prototype пока используется repeat($._procedure_prototype_modifier) перед обязательным foreign/compiler/intrinsic/elsewhere modifier.

Проверить отдельное sequence rule по образцу procedure literal, чтобы parser не сворачивал первый modifier раньше времени. Финальный обязательный modifier (#foreign, #compiler, #intrinsic, #elsewhere, #entry_point) должен остаться отдельным полем.

До изменения посмотреть parse --debug на минимальной цепочке из одного, двух и трёх modifier tokens. Сравнить, на каком token происходит reduce/reduce. Проверить одиночные и двойные modifier combinations, чтобы не сломать уже работающие формы.

## 5. Анонимный union и последующий assignment в cephes.jai

Контекст:

~~~jai
frexp :: (x: float64) -> (result: float64, pow2: s32) {
    union {
        _float64: float64;
        _u64:     u64;
    }

    _float64 = x;
}
~~~

В текущей грамматике struct_definition присутствует в _field_member, но отсутствует в _block_body. Jai допускает локальный анонимный union, поэтому первая гипотеза — block grammar не принимает aggregate definition как самостоятельную конструкцию.

Проверить минимальный corpus:
- локальный union { a: u32; b: f32; };
- локальный struct { a: u32; }, если это допустимая форма;
- обычный assignment после закрывающей скобки;
- aggregate declaration внутри другого aggregate, чтобы не повредить существующий путь.

Если достаточно добавить $.struct_definition в _block_body, измерить цену и прогнать corpus. Если ошибка остаётся, исследовать scanner token для _float64 и разбор anonymous aggregate — не менять identifier rule первым делом.

## 6. #assert: не расширять без доказанного failing example

Текущий assert_statement уже покрывает основные формы:

~~~jai
#assert !(flags & .POINTER);
#assert false "message";
#assert(ASPECT <= 1);
~~~

Ошибка how_to/027_if_case.jai из текущего handoff — сложный процедурный тип внутри case, а не #assert. Ошибки remapping вида remove=#assert(false) относятся к синтаксису RHS в #insert.

Перед изменением assert rule получить точную failing source line и отдельный minimal probe. Не расширять assert_statement на общую expression grammar.


## Результаты прогонов (2026-12-07)

### 1. Локальный анонимный union — принято

`_block_body` получил `$.struct_definition`. Corpus: 84/84 (+2 кейса).
SDK 659 → 661 (Math/cephes.jai, Math/module.jai), Jay 161 → 163,
регрессий 0. STATE_COUNT 18 389 → 18 391, parser.c 71.40 → 71.42 MB,
генерация 105 s. Коммит: «Accept a local aggregate definition as a statement».

### 2. Procedure types и #c_call — заблокировано, три варианта отклонены

- Расширить обязательный модификатор прототипа до `$.procedure_modifier`
  (`f :: () -> void #c_call;` парсится): **8 регрессий**
  (Bindings_Generator/tests/{linux,macos,windows}, Gamepad/macos,
  ImGui/unix, Input/macos, Objective_C/cocoa, Runtime_Support),
  1 исправление. Отклонено.
- То же, но только `'#c_call'`: 4 регрессии (Gamepad/macos, Input/macos,
  Objective_C/cocoa, Runtime_Support) и падение corpus-теста
  «multiple procedure modifiers before body». Отклонено.
- `$.procedure_type` в value-слотах `_list_item` и `procedure_return_item`
  (для `-> ((x: s32) -> void #c_call)`): unresolved conflict
  `_procedure_literal_modifier_repeat1` против `procedure_type_repeat1`
  после `( params )`. Вариант с `seq('(', $.procedure_type, ')')` даёт тот же
  конфликт. Отклонено.

Причина: прототип и procedure_type различаются только джойном
`(params) [-> returns] [modifiers]`, и любой новый путь делает их
неразличимыми после `(params)`.

### 5. for-ranges — локальная форма не помогла

`_for_range` + `_for_endpoint` (number, identifier, postfix, binary,
unary, parenthesized) вместо `$._expression` в iterable: генерация прошла,
STATE_COUNT 18 389 → 18 500, но `for i: index+1..args.count-1 stmt` всё ещё
ERROR/MISSING, а `for : x` (expansion) сломался. Отклонено.

Вывод: конфликт не в отсутствии отдельного правила, а в границе
iterable/body — нужен другой подход (например, явный terminator или
разбор того, почему reduce после первого имени выигрывает), а не ещё одна
форма диапазона.


### 3. Цепочка модификаторов перед обязательным #foreign — заблокировано

Реальные failing строки (nvtt, 3 файла):

    createToksvigMap :: (this: *Surface) -> Surface
        #cpp_method #cpp_return_type_is_non_pod #foreign libnvtt "sym";

Что показал разбор:
- `#cpp_method #foreign lib "s"` (один модификатор) — CLEAN;
- `#cpp_method #cpp_return_type_is_non_pod #foreign ...` (два
  single-keyword) — ERROR, причём парсер вообще не строит prototype:
  значение объявления становится `parenthesized_list`, дальше `-> void` в ERROR;
- два single-keyword без `#foreign` тоже ERROR.

Причина: после `(params) -> T` видны и procedure_literal, и procedure_prototype,
и второй single-keyword модификатор попадает в run-правило литерала
(prec 2), после чего парсеру нужен body `{`. Один модификатор в run не
попадает (run требует ≥2), поэтому там всё работает.

Три варианта замерены и отклонены:
1. Отдельный `_procedure_prototype_modifier_sequence` (prec 3) →
   conflict из пяти интерпретаций на `#entry_point` (он одновременно
   single-keyword модификатор и обязательный модификатор прототипа).
2. Убрать `#entry_point` из общего списка → следующий conflict:
   `procedure_modifier procedure_modifier` против `type_directive_repeat1`
   (те же токены повторяются в `#type ... #c_call`).
3. Общее run-правило для литерала и прототипа (один target редукции,
   только single-keyword) → conflict переносится на выбор родителя после
   run (`_procedure_literal_modifier` vs `procedure_prototype_repeat1` на
   `inline`). Это и есть суть: решение отложено за токены, которые
   принимают оба родителя.

Вывод: пока prototype и procedure_literal различаются только наличием
body, любая общая цепочка модификаторов неоднозначна. Нужен другой
признак на уровне грамматики (отдельный маркер прототипа) — это уже
дизайн-решение, а не локальная правка. Вместе с пунктом 2 это одна и та же
стена.

## Рекомендуемая последовательность

1. _float64 / local anonymous union — небольшое изолированное изменение.
2. Procedure types и #c_call — точечная работа с type positions.
3. Modifier chain перед обязательным modifier — использовать подход, уже применённый для procedure literals.
4. #insert — три самостоятельные формы; remapping RHS ограничивать по реальным примерам.
5. for ranges — сначала debug trace, затем локальная форма endpoint; глобальный refactor только при необходимости.
6. #assert — только если найдётся отдельный подтверждённый пример.

Не объединять пункты в один commit. Каждое изменение должно иметь отдельный corpus test и отдельные показатели генерации.

## Definition of done для каждого пункта

- Добавлены минимальные corpus cases до принятия изменения.
- Все новые случаи разбираются без ERROR / MISSING.
- Полный corpus проходит без обновления expected trees вслепую.
- SDK scan показывает, какие файлы стали clean.
- Ни один ранее clean SDK/Jay файл не регрессировал.
- Проверены git diff --check, STATE_COUNT, LARGE_STATE_COUNT, SYMBOL_COUNT, размер parser.c, время генерации и peak RSS.
- Только после этого изменение переносится из experiment copy в основную ветку отдельным commit.
