# Orçamento de Serviço - Innomach

Formulário web (página única, sem backend) para a equipe de pós-venda da Innomach preencher dados de orçamento/ordem de serviço (cliente, equipamento, peças, mão de obra e deslocamento) e gerar um PDF formatado com a marca da empresa.

## Como usar

Abra `Orcamento_Innomach.html` em qualquer navegador (Chrome, Edge, Firefox). Não precisa de instalação, servidor ou login.

- Preencha os campos; os totais são calculados automaticamente.
- Use "+ Adicionar item" para incluir mais peças.
- Marque "não incluso" para zerar mão de obra, deslocamento ou KM quando não cobrados.
- Clique em "Gerar PDF" para baixar o orçamento formatado.
- Os dados preenchidos ficam salvos no navegador (localStorage) enquanto você trabalha.

## Hospedagem

Este é um arquivo HTML estático. Pode ser hospedado em qualquer serviço de páginas estáticas (GitHub Pages, Netlify, Vercel) ou aberto diretamente do disco.

Para publicar com GitHub Pages: Settings → Pages → Branch `main` → pasta `/ (root)`.
