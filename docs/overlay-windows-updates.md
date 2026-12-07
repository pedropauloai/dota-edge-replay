# Instalador Windows e atualizações do Overlay

O primeiro instalador NSIS precisa ser baixado manualmente por quem hoje tem o ZIP 0.2.1. A versão portátil não contém atualizador. Feche a versão anterior antes de abrir o instalador; o aplicativo mantém o perfil Windows `FORMULADOTA Overlay` e a licença armazenada com DPAPI para o mesmo usuário. Copiar a pasta ou o ZIP para outra pessoa não transfere a licença válida.

O instalador por usuário usa `br.com.formuladota.overlay`, sem solicitar elevação, sem executar o Overlay ao concluir e sem apagar o perfil. As versões seguintes consultam o feed oficial autenticado em segundo plano. O aplicativo não se fecha nem se reinicia sozinho: o assinante escolhe instalar pelo ícone da bandeja, com o Dota 2 fechado. A falta de telemetria GSI não é tratada como evidência de que o jogo fechou. Sem licença ativa, não se consulta o feed nem se instala uma atualização já baixada.

## Gerar uma versão assinada

Em Windows, com Go, Node, uma credencial Authenticode autorizada e `FD_OVERLAY_UPDATE_PUBLISHER` com o Subject/DN exato do certificado (por exemplo, o valor de `SignerCertificate.Subject` da conta que fará o lançamento):

```powershell
cd companion/overlay
npm ci
node --test .\test\overlay-update.test.cjs
npm run package:installer
```

Use a configuração de assinatura padrão de electron-builder no ambiente de lançamento. Nunca inclua material de assinatura no repositório, instalador ou manifesto. O build falha sem publisher/assinatura; confira o código de saída antes de promover qualquer arquivo. Ele não publica nada: prepare `dist-installer/latest.yml` e `FORMULADOTA-Overlay-Setup-<versao>.exe` para a API privada; o bloqueio inicial de diferenças significa que não é preciso servir o blockmap. Preserve o mesmo identificador do app e o mesmo publisher autorizado em versões posteriores. Não disponibilize builds de teste sem assinatura por esse feed.

O launcher restringe requisições ao host e caminho oficiais, baixa somente um instalador NSIS estável da versão anunciada e valida SHA-512, Authenticode, publisher e ProductVersion. Verifica novamente o instalador no clique. O cliente não usa a assinatura implícita do Windows como única garantia, não segue redirecionamento externo e não atualiza no encerramento. Um erro de verificação mantém a versão já instalada.
