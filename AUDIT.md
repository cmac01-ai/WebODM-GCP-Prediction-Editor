# Revisão técnica — 0.3.4 → 0.4.0 experimental

## Parecer

Registro histórico da auditoria de 0.3.4 e preparação de 0.4.0. O autor relatou funcionamento perfeito de 0.4.0 no WebODM 4.1.1 em 6 de dezembro de 2026. Não constitui certificação de segurança nem validação de todos os ambientes.

| Achado na 0.3.4 | Tratamento nesta versão |
|---|---|
| `fast_worker.py`: traceback e mensagem integral de exceção podem conter URL autenticada/token | Suprimidos detalhes; log/status registram classe da exceção; logging de bibliotecas desabilitado no worker; token retirado do ambiente do worker após leitura. Status de falha não expõe mensagens antigas. |
| `fast_check`: exceção ValueError podia ser devolvida integralmente | Retorno de diagnóstico genérico e classe da exceção. |
| Acesso ao sistema de arquivos e nós por is_staff ou is_superuser | Ações de configuração e processamento agora exigem superusuário, devido ao acesso amplo a dados e credenciais do servidor. |
| `fast_start`: verificação de tarefa concorrente sem exclusão mútua; pai regravava status após iniciar worker | Lock exclusivo de admissão e retirada da regravação concorrente do PID (não utilizado); falha de Popen marca tarefa como failed. Restam recuperação de crash e janela de 12h. |
| Caminho vazio/relativo podia ser resolvido pelo servidor; exemplo D:\teste2 fixo | Exigência de caminho absoluto; removido valor de fotos específico da instalação. |
| `fast_discard`: registro do nó poderia apontar para outro host/porta desde criação | Confere host e porta originais antes da remoção, além de UUID, proprietário, status, lock e JSONs locais. Não há exclusão direta de pastas pelo plugin. |
| `reference_lla.json`: booleanos/números não finitos | Validação mais rigorosa na extração e no descarte; rejeição de symlink nos arquivos locais de jobs. |
| `opensfm` em NodeODX podia apontar por symlink para fora da pasta da tarefa | Verifica contenção da pasta resolvida. |
| CSV com célula XYZ vazia era interpretada como zero | Células vazias rejeitadas; cabeçalho `type` também aceito. Exemplo CSV substituído por dados fictícios. |
| Dicionários JS de pontos suscetíveis a nomes de propriedades especiais | Mapas de consulta sem protótipo. |
| Interface somente em português | Catálogos JSON inglês/português; escolha independente ou automática; fallback inglês e descoberta de novos catálogos. |
| Manifesto mínimo 0.7.1 sem comprovação e experimental=false | Requisito conservador 4.1.1 (versão validada pelo autor para 0.3.4); experimental=true, descrição em inglês. |
| Sem licença, URL de repositório, documentação e testes | Documentação inicial e testes locais incluídos; licença e repositório pendentes de decisão do autor. |

## Riscos conhecidos e verificações complementares

- Teste real de instalação, templates, AJAX, permissões por projeto, conexão PyODX com token, nó sem token, processamento, recuperação, descarte e exportação no WebODM 4.1.1. Testar atualização de 0.3.4 e outros ambientes suportados. A versão mínima não implica suporte comprovado a versões posteriores.
- Revisar a segurança de transporte e logs de WebODM/NodeODX/PyODX (tokens podem trafegar conforme implementação da API; não se garante criptografia em configurações HTTP), isolamento de dados persistentes, política de retenção, limites de tamanho total de downloads e fotos, timeouts, recuperação de workers e locks órfãos. Logs antigos da 0.3.4 podem conter segredos; não os compartilhe, e considere rotacionar tokens potencialmente expostos. Não foram encontradas credenciais de nó embutidas no pacote recebido; a identificação/contato de autor do manifesto foi preservada.
- Validar a implementação de controle de acesso e proteção CSRF com WebODM real. Verificar se os usuários que operam o processamento rápido são superusuários. A escolha de restringir esse fluxo é deliberada, não exigência do WebODM.
- Checkpoints participam do ajuste ENU na 0.3.4; a lógica geométrica foi preservada. Por decisão metodológica do autor, GCP e CHECK devem participar igualmente do refinamento da predição de pixels. A classificação é preservada; a independência dos CHECK se aplica ao processamento fotogramétrico posterior, não à preparação das observações. Verificar aproximação SIRGAS, referenciais verticais, câmeras não suportadas e acurácia com datasets de referência. Predições não substituem validação fotogramétrica.
- Internacionalização usa JSON customizado para independência de idioma/compilação; a documentação oficial oferece gettext nativo, que poderá ser adotado se necessário. Fragmentos de frases dinâmicas dificultam a gramática de alguns idiomas: futuramente usar mensagens completas com placeholders. Revisão humana de traduções recomendada.
- Autor confirmou AGPL-3.0 e o repositório público cmac01-ai/WebODM-GCP-Prediction-Editor. O PyODX declara BSD-3-Clause. A revisão de toda a cadeia transitiva e de direitos de terceiros não é exaustiva. A publicação da release e o PR continuam pendentes.

## Testes realizados no ambiente de análise

- Sintaxe Python (py_compile) e JavaScript (node --check).
- Seis testes Python: catálogos, descoberta de idioma adicional, UUID, extração seletiva, rejeição de coordenadas inválidas e arquivos ausentes.
- Cinco verificações geométricas Node.js e dez comparações numéricas com 0.3.4 (conversão CRS, ENU e projeção perspective/brown).
- Teste Node.js com DOM simulado para seleção automática/explicitamente configurada, fallback e tradução de mensagens. Não equivale a teste de interface em navegador real.

## Referência

https://docs.webodm.org/plugin-development-guide/#localization
https://docs.webodm.org/plugin-development-guide/#publishing-your-plugin
