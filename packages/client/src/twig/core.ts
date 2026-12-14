/** Built-in Twig 3 vocabulary, plus the most common Symfony bridge tags. */
export interface Entry {
  name: string;
  signature: string;
  description: string;
  /** Documentation page; none for the project's own entries. */
  url?: string;
}

const DOC = 'https://twig.symfony.com/doc/3.x';
const SYMFONY_REF = 'https://symfony.com/doc/current/reference/twig_reference.html';

type Raw = [name: string, signature: string, description: string, url?: string];

const entries = (kind: string, list: Raw[]): Entry[] =>
  list.map(([name, signature, description, url]) => ({
    name,
    signature,
    description,
    url: url ?? `${DOC}/${kind}/${name.replace(/\s+/g, '')}.html`,
  }));

export const TAGS = entries('tags', [
  ['apply', '{% apply filter %}…{% endapply %}', 'Applies filters to the block content.'],
  ['autoescape', "{% autoescape 'html' %}…{% endautoescape %}", 'Sets the escaping strategy for the block, or disables it with `false`.'],
  ['block', '{% block name %}…{% endblock %}', 'Defines a block that child templates can override. Short form: `{% block name value %}`.'],
  ['cache', "{% cache 'key' ttl(300) %}…{% endcache %}", 'Caches the block output (requires twig/cache-extra).'],
  ['deprecated', "{% deprecated 'message' %}", 'Triggers a deprecation notice when the template is used.'],
  ['do', '{% do expression %}', 'Evaluates an expression without printing it.'],
  ['else', '{% else %}', 'Alternative branch of `if`, `for` (empty sequence) or `guard`.', `${DOC}/tags/if.html`],
  ['elseif', '{% elseif condition %}', 'Additional condition of an `if`.', `${DOC}/tags/if.html`],
  ['embed', "{% embed 'template.html.twig' with {…} %}…{% endembed %}", 'Includes a template and overrides some of its blocks.'],
  ['extends', "{% extends 'base.html.twig' %}", 'Makes this template a child of another one.'],
  ['flush', '{% flush %}', 'Flushes the output buffer.'],
  ['for', '{% for item in items %}…{% else %}…{% endfor %}', 'Loops over a sequence or mapping. `loop` gives the iteration state.'],
  ['from', "{% from 'macros.html.twig' import name as alias %}", 'Imports some macros of a template.'],
  ['guard', '{% guard function name %}…{% else %}…{% endguard %}', 'Renders the block only if a function, filter or test exists.'],
  ['if', '{% if condition %}…{% elseif other %}…{% else %}…{% endif %}', 'Conditional rendering.'],
  ['import', "{% import 'macros.html.twig' as forms %}", 'Imports all macros of a template under a variable.'],
  ['include', "{% include 'template.html.twig' with {…} only %}", 'Renders another template. Prefer the `include()` function.'],
  ['macro', '{% macro name(arg, other = default) %}…{% endmacro %}', 'Defines a reusable piece of template, called like a function.'],
  ['sandbox', '{% sandbox %}{% include … %}{% endsandbox %}', 'Enables the sandbox mode for included templates.'],
  ['set', '{% set name = value %} or {% set name %}…{% endset %}', 'Assigns a value, or captures the block output, into a variable.'],
  ['types', "{% types { name: 'Type' } %}", 'Declares the types of template variables (Twig 3.13+).'],
  ['use', "{% use 'blocks.html.twig' %}", 'Imports the blocks of another template (horizontal reuse).'],
  ['verbatim', '{% verbatim %}…{% endverbatim %}', 'Outputs the block content as is, without parsing Twig in it.'],
  ['with', '{% with {…} only %}…{% endwith %}', 'Creates a new inner scope with the given variables.'],
  ['trans', '{% trans with {…} from domain into locale %}…{% endtrans %}', 'Translates the block content (Symfony).', `${SYMFONY_REF}#trans`],
  ['trans_default_domain', "{% trans_default_domain 'domain' %}", 'Sets the default translation domain of the template (Symfony).', `${SYMFONY_REF}#trans-default-domain`],
  ['form_theme', "{% form_theme form 'theme.html.twig' %}", 'Sets the themes used to render a form (Symfony).', `${SYMFONY_REF}#form-theme`],
  ['stopwatch', "{% stopwatch 'event' %}…{% endstopwatch %}", 'Times the block in the Symfony profiler (Symfony).', `${SYMFONY_REF}#stopwatch`],
]);

export const FILTERS = entries('filters', [
  ['abs', 'number|abs', 'Absolute value.'],
  ['batch', 'items|batch(size, fill = null, preserve_keys = true)', 'Splits a sequence into chunks of the given size.'],
  ['capitalize', 'string|capitalize', 'Uppercases the first character and lowercases the rest.'],
  ['column', 'items|column(name, index = null)', 'Values of a single column of a sequence of mappings or objects.'],
  ['convert_encoding', "string|convert_encoding('UTF-8', 'ISO-8859-1')", 'Converts a string from one encoding to another.'],
  ['date', "date|date('Y-m-d', timezone = null)", 'Formats a date.'],
  ['date_modify', "date|date_modify('+1 day')", 'Modifies a date with a relative format.'],
  ['default', "value|default('fallback')", 'The fallback value when the value is undefined or empty.'],
  ['e', "value|e(strategy = 'html')", 'Alias of `escape`.', `${DOC}/filters/escape.html`],
  ['escape', "value|escape(strategy = 'html')", 'Escapes a string for the given context: html, js, css, url, html_attr.'],
  ['filter', 'items|filter(v => condition)', 'Keeps the elements for which the arrow function returns true.'],
  ['find', 'items|find(v => condition)', 'The first element for which the arrow function returns true.'],
  ['first', 'items|first', 'First element of a sequence, mapping or string.'],
  ['format', "'%s %d'|format(a, b)", 'Formats a string like PHP `sprintf`.'],
  ['invoke', 'callable|invoke(…args)', 'Calls an arrow function or callable with the given arguments.'],
  ['join', "items|join(glue = '', and = null)", 'Joins the elements into a string.'],
  ['json_encode', 'value|json_encode(options = null)', 'JSON representation of a value.'],
  ['keys', 'mapping|keys', 'Keys of a mapping or sequence.'],
  ['last', 'items|last', 'Last element of a sequence, mapping or string.'],
  ['length', 'value|length', 'Number of elements of a sequence or mapping, or length of a string.'],
  ['lower', 'string|lower', 'Lowercases a string.'],
  ['map', 'items|map(v => expression)', 'Applies an arrow function to each element.'],
  ['merge', 'items|merge(other)', 'Merges sequences or mappings.'],
  ['nl2br', 'string|nl2br', 'Inserts `<br />` before newlines.'],
  ['number_format', "number|number_format(decimals = 0, point = '.', thousands = ',')", 'Formats a number.'],
  ['raw', 'value|raw', 'Marks the value as safe: it is not escaped.'],
  ['reduce', 'items|reduce((carry, v) => expression, initial = null)', 'Reduces a sequence to a single value.'],
  ['replace', "string|replace({'from': 'to'})", 'Replaces placeholders in a string.'],
  ['reverse', 'items|reverse(preserve_keys = false)', 'Reverses a sequence, mapping or string.'],
  ['round', "number|round(precision = 0, method = 'common')", 'Rounds a number: common, ceil or floor.'],
  ['shuffle', 'items|shuffle', 'Randomizes the order of a sequence or the characters of a string.'],
  ['slice', 'items|slice(start, length = null, preserve_keys = false)', 'Extracts a slice of a sequence, mapping or string. Also `items[start:length]`.'],
  ['sort', 'items|sort((a, b) => a <=> b)', 'Sorts a sequence or mapping.'],
  ['spaceless', 'html|spaceless', 'Removes whitespace between HTML tags (deprecated).'],
  ['split', "string|split(delimiter, limit = null)", 'Splits a string into a sequence.'],
  ['striptags', "html|striptags(allowed = '')", 'Strips HTML and PHP tags.'],
  ['title', 'string|title', 'Titlecases a string.'],
  ['trim', "string|trim(chars = ' ', side = 'both')", 'Strips whitespace or the given characters at the start and end.'],
  ['upper', 'string|upper', 'Uppercases a string.'],
  ['url_encode', 'value|url_encode', 'Percent-encodes a string, or a mapping as a query string.'],
]);

export const FUNCTIONS = entries('functions', [
  ['attribute', 'attribute(object, method, arguments = [])', 'Accesses a dynamic attribute of a variable.'],
  ['block', "block('name', template = null)", 'Renders a block, optionally from another template.'],
  ['constant', "constant('App\\\\Entity\\\\Post::STATUS', object = null)", 'Value of a PHP constant or enum case.'],
  ['cycle', 'cycle(values, position)', 'Cycles over a sequence of values.'],
  ['date', "date(date = 'now', timezone = null)", 'Converts a value to a date, for comparisons.'],
  ['dump', 'dump(…values)', 'Dumps variables (debug mode only).'],
  ['enum', "enum('App\\\\Enum\\\\Status')", 'An enum, to access its cases and methods.'],
  ['enum_cases', "enum_cases('App\\\\Enum\\\\Status')", 'All the cases of an enum.'],
  ['include', "include('template.html.twig', variables = {}, with_context = true)", 'Renders another template and returns its output.'],
  ['max', 'max(…values)', 'Largest value.'],
  ['min', 'min(…values)', 'Smallest value.'],
  ['parent', 'parent()', 'Renders the parent block content, inside an overriding block.'],
  ['random', 'random(values = null, max = null)', 'A random value: number, element or character.'],
  ['range', 'range(low, high, step = 1)', 'A sequence of numbers or letters. Also `low..high`.'],
  ['source', "source('template.html.twig', ignore_missing = false)", 'Raw content of a template, without rendering it.'],
  ['template_from_string', 'template_from_string(template, name = null)', 'Loads a template from a string.'],
]);

export const TESTS = entries('tests', [
  ['constant', "value is constant('App\\\\Entity\\\\Post::DRAFT')", 'Whether the value equals a PHP constant.'],
  ['defined', 'value is defined', 'Whether the variable or attribute exists.'],
  ['divisible by', 'number is divisible by(3)', 'Whether a number is divisible by another.'],
  ['empty', 'value is empty', 'Whether the value is an empty string, sequence or mapping, null or false.'],
  ['even', 'number is even', 'Whether a number is even.'],
  ['iterable', 'value is iterable', 'Whether the value is an array or a Traversable.'],
  ['mapping', 'value is mapping', 'Whether the value is a mapping (array with keys, or object).'],
  ['none', 'value is none', 'Alias of `null`.', `${DOC}/tests/null.html`],
  ['null', 'value is null', 'Whether the value is null.'],
  ['odd', 'number is odd', 'Whether a number is odd.'],
  ['same as', 'value is same as(other)', 'Strict comparison (`===`).'],
  ['sequence', 'value is sequence', 'Whether the value is a sequence (list).'],
]);

/** Tags that wrap a body and need an `end…` tag. */
export const PAIRED_TAGS = new Set([
  'apply', 'autoescape', 'block', 'cache', 'embed', 'for', 'guard', 'if', 'macro', 'sandbox', 'set',
  'verbatim', 'with', 'trans', 'stopwatch',
]);
