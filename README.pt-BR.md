# GCP Prediction Editor — 0.4.0

Plugin comunitário experimental para WebODM, de Claudio Capato. Testado pelo autor no WebODM 4.1.1. Prediz e permite confirmar manualmente a posição de GCPs e CHECKs nas fotografias usando orientação OpenSfM. O processamento rápido opcional utiliza PyODX 1.5.14 e NodeODX.

## Capturas de tela

### Interface do GCP Prediction Editor

Editor interativo para importação de pontos de controle,
gerenciamento de observações nas fotografias, confirmação
de coordenadas de imagem e exportação para o WebODM.

![Interface do editor](screenshots/01-editor-interface.png)

### Processamento rápido OpenSfM com PyODX

Processamento rápido das orientações utilizando PyODX
e NodeODX, incluindo o descarte seguro dos dados temporários.

![Processamento PyODX](screenshots/02-pyodx-processing.png)

### Predição progressiva de GCPs e CHECKs

Predição progressiva dos pontos de controle e verificação
nas fotografias aéreas.

Este exemplo utiliza 165 fotografias e 10 pontos terrestres.
Tanto os GCPs quanto os CHECKs participam do refinamento
da predição.

As coordenadas terrestres originais foram ocultadas
por questões de privacidade.

![Predição progressiva](screenshots/03-progressive-prediction.png)


## Instalação e uso

1. Faça backup dos dados e do plugin anterior. Em Administração → Plugins → Load Plugin (.zip), carregue o ZIP da release, ative e reinicie se necessário. Não mantenha duas versões com o mesmo ID.
2. Selecione uma tarefa WebODM com os dados OpenSfM ou carregue `reconstruction.json` e `reference_lla.json` da mesma reconstrução.
3. Alternativamente, como superusuário, selecione um NodeODX cadastrado e uma pasta absoluta de fotos no servidor. Teste a conexão e execute a orientação rápida. As fotos são enviadas ao nó selecionado. Descarte o processamento temporário somente após a extração dos JSONs.
4. Selecione a pasta local de fotos no navegador para visualização, verificando nomes e dimensões. Importe CSV `id,x,y,z,tipo` (ou `type`), com GCP ou CHECK. Informe EPSG e deslocamento vertical adequados.
5. Confirme manualmente as marcações. O refinamento progressivo exige pelo menos três pontos distintos, duas fotos e seis marcações. Salve marcações JSON ou exporte `gcp_list.txt` (somente observações confirmadas).

## Metodologia

GCP e CHECK participam igualmente da predição e do refinamento de coordenadas de imagem. A finalidade é associar coordenadas terrestres a pixels, não realizar o ajuste fotogramétrico definitivo. As coordenadas topográficas e a classificação são preservadas, inclusive a convenção CHK- na exportação. No processamento posterior, configure e verifique que os CHECK não participam do ajuste de controle antes de avaliar a exatidão independente.

## Idiomas

Automático, inglês e português brasileiro. A preferência é local ao navegador; salve as marcações antes de trocar de idioma. Para contribuir com traduções JSON, consulte [TRANSLATING.md](TRANSLATING.md).

## Limitações

Modelos perspective e brown. Suporte a WGS84 geográfico/UTM e zonas SIRGAS 2000 selecionadas, com aproximação pelo elipsoide WGS84; não realiza transformação oficial de datum nem conversão geoidal. Confira CRS, alturas, dimensões e cada observação. Prefira JPEG. O processamento rápido requer superusuário, acesso à pasta do servidor e nó confiável. Use transporte seguro; recuperação de falhas, locks órfãos e retenção de arquivos exigem atenção administrativa. Outros ambientes e versões não foram validados extensivamente. Consulte [README.md](README.md) e [AUDIT.md](AUDIT.md).

## Licença e créditos

Copyright (c) 2026 Claudio Capato. AGPL-3.0-only; consulte LICENSE. PyODX é uma dependência separada BSD-3-Clause. Agradecimento a Piero pela orientação técnica e incentivo à publicação.

[English](README.md)
