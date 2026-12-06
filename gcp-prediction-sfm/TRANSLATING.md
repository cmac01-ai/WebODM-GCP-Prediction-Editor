# Translating the plugin / Traduzindo o plugin

The beta uses standalone JSON catalogs to allow an independent plugin language selector, without requiring a frontend rebuild or gettext compilation. This is a plugin-specific implementation, not WebODM's native gettext integration. Legacy Portuguese source strings are stable message identifiers; the English catalog supplies the fallback text. Do not translate keys, state identifiers, file names or the data format.

1. Copy `locale/en.json` to `locale/es.json` (or a BCP 47 code such as `fr`, `de`, `it`, `es-MX`).
2. Set `name` to the language's native display name, e.g. `Español`.
3. Translate only values inside `messages`. Keep leading/trailing spaces and newline escapes: some values are fragments of dynamic messages. Missing or empty values fall back to English. Files must be valid UTF-8 JSON.
4. Place the file in the installed plugin's `locale` folder, then reload the page. The new language is discovered automatically; no changes to Python or JavaScript are necessary. Select it in Language. Do not add a translation file from an untrusted source without reviewing it.
5. Submit the catalog to the plugin maintainer for review; check both ordinary and administrative views, progress, errors, confirmations and export controls. External library/browser error details may remain in their original language.

## Português

Copie `locale/en.json` para o código do novo idioma (por exemplo, `es.json`). Altere `name` e somente os valores de `messages`, sem alterar as chaves. Preserve espaços e quebras de linha. Coloque o JSON na pasta `locale` do plugin e recarregue a página; ele aparecerá automaticamente no seletor. Não é preciso modificar o código-base nem compilar arquivos. Traduções faltantes utilizam o inglês. Salve suas marcações antes de alterar o idioma, pois a interface será recarregada.
