# Publicar o inventário (passo a passo para o Claude)
1. SQL: inv/0021_inventario.sql no SQL Editor (Run without RLS).
2. GitHub upload (Conectaproject/conecta-ativos, main):
   - src/lib: inventario.functions.ts, inventario-ia.server.ts, inventario-offline.ts
   - src/components/inventario: envio.ts
   - src/routes/_authenticated: admin.inventarios.index.tsx, admin.inventarios.$id.tsx, admin.inventarios.item.$itemId.tsx, coleta.$id.tsx
   - public: sw-inventario.js, manifest.webmanifest
   - src/lib: assinatura.ts, gmail-script.ts (ajuste da letra do e-mail; código em code/)
3. admin.tsx: navAdmin += { to: "/admin/inventarios", label: "Inventários", icon: ClipboardCheck } depois de Projetos.
4. Script do Gmail da Marina: trocar font-size:14px por 13px;line-height:1.45 e tirar a linha de texto da ASSINATURA; nova versão da implantação.
5. Marina cola a chave sk-ant- em /admin/inventarios (Configurar a IA).
6. Teste: criar inventário de teste, 2 itens (foto + fala), conferir IA, planilha; modo avião no celular; apagar o teste.
