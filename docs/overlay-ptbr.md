# Português brasileiro do Overlay

A edição brasileira usa os nomes curtos do [catálogo público da Valve](https://www.dota2.com/datafeed/herolist?language=brazilian). IDs secundários ausentes do catálogo web têm rótulos editoriais separados em `companion/names.aliases.pt-BR.json`. IDs futuros desconhecidos recebem rótulo neutro; as marcas e nomes próprios oficiais não são traduzidos.

Atualize os dados com `node companion/tools/valve_names_ptbr.cjs`, `node companion/tools/localize_guides.cjs` e `node companion/tools/localize_profiles.cjs`. Os geradores de guias/avisos preservam métricas, horários e amostras e rejeitam templates novos sem tradução.

Teste com `go test ./...` em `companion` e `node --test companion/tools/localize_guides.test.cjs companion/tools/localize_profiles.test.cjs` na raiz. Para conferir o aplicativo sem abrir o Dota, defina `OVERLAY_PTBR_TEST_OUTPUT` como o caminho absoluto para uma cópia temporária da fixture antes do teste Go, e execute em Electron `companion/tools/localization_fixture.cjs` passando esse arquivo como argumento.
