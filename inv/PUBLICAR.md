# Publicar o inventário + app (passo a passo para o Claude)
1. SQL no SQL Editor (Run without RLS), nesta ordem: inv/0021_inventario.sql, inv/0022_inventario_equipe.sql.
2. Supabase > Authentication > URL Configuration: conferir se https://conectaativos.ind.br/** está em Redirect URLs (link de senha da equipe vai para /app/senha).
3. GitHub upload (Conectaproject/conecta-ativos, main):
   - src/lib: inventario.functions.ts, inventario-ia.server.ts, inventario-offline.ts
   - src/components/inventario: envio.ts
   - src/routes/_authenticated: admin.inventarios.index.tsx, admin.inventarios.$id.tsx, admin.inventarios.item.$itemId.tsx
   - src/routes: app.index.tsx, app.coleta.$id.tsx, app.senha.tsx   (NÃO subir _authenticated/coleta.$id.tsx: foi para /app)
   - public: sw-inventario.js, manifest.webmanifest
   - src/lib: assinatura.ts, gmail-script.ts (ajuste da letra do e-mail; código em code/)
4. admin.tsx: navAdmin += { to: "/admin/inventarios", label: "Inventários", icon: ClipboardCheck } depois de Projetos
   (e o mesmo para as vendedoras). Conferir se __root mostra cabeçalho do site em /app; se mostrar, esconder em /app.
5. Script do Gmail da Marina: font-size 13px;line-height:1.45, tirar a linha de texto da ASSINATURA; nova versão.
6. Marina cola a chave sk-ant- em /admin/inventarios (Configurar a IA).
7. Teste: inventário de teste, 2 itens (foto + fala), IA, planilha; /app no celular: entrar, instalar, modo avião, coletar,
   voltar o sinal e ver enviar; convite de equipe com e-mail de teste; apagar o teste.
