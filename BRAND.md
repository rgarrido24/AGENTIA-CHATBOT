# Agentia — Kit de Marca

Documento de referencia de identidad visual para Claude Code y cualquier herramienta de IA. Usar siempre este archivo como fuente de verdad al crear UI, videos, presentaciones o materiales de marca.

---

## Nombre de Marca

| Contexto | Uso |
|----------|-----|
| Nombre comercial | **Agentia** |
| Nombre en mayúsculas | **AGENTIA** |
| Dominio | agentia.software |
| Nombre formal | Agentia Software |
| En UI compacta (headers, chips) | agentia (minúsculas) |
| Razón social | Garrido Holdings S.A.S. |

---

## Logo

### Descripción del isotipo
- Forma: letra **A** construida con trazos de circuito impreso (PCB tracks)
- Estilo: geométrico, tecnológico, simétrico
- Nodos de circuito (círculos pequeños) en los extremos de los trazos
- Flecha/triángulo implícito en el centro de la A apuntando hacia arriba
- Sin serif, sin elementos decorativos externos

### Descripción del logotipo
- Texto: **AGENTIA** en mayúsculas
- Tipografía: bold, geométrica, sans-serif (similar a Montserrat ExtraBold o Bebas Neue)
- Color: mismo verde oscuro del isotipo
- Posición: debajo del isotipo, centrado

### Archivo del logo
- Logo PNG: `/public/agentia-logo.png` (cuando esté disponible)
- Fondo del logo original: blanco/gris claro (`#f5f5f5`)

---

## Paleta de Colores

### Colores primarios (extraídos del logo)

```css
/* Verde principal — cuerpo del logo */
--agentia-green-dark:    #1a3d1f;   /* Verde oscuro base */
--agentia-green-mid:     #2d6b35;   /* Verde medio */
--agentia-green-primary: #2e7d32;   /* Verde vibrante central */
--agentia-green-light:   #4caf50;   /* Verde claro / highlight */

/* Gradiente principal del isotipo */
--agentia-gradient: linear-gradient(135deg, #1a3d1f 0%, #2d7a3a 50%, #4caf50 100%);
```

### Colores secundarios / UI

```css
/* Fondos oscuros para paneles y dashboards */
--agentia-bg-dark:       #080d10;   /* Fondo más oscuro */
--agentia-bg-panel:      #0d1a0f;   /* Fondo panel con tinte verde */
--agentia-bg-card:       #111f14;   /* Cards y contenedores */
--agentia-bg-elevated:   #1a2e1d;   /* Elementos elevados */

/* Bordes */
--agentia-border:        rgba(46, 125, 50, 0.2);   /* Borde sutil verde */
--agentia-border-active: rgba(76, 175, 80, 0.5);   /* Borde activo */

/* Texto */
--agentia-text-primary:  #e8f5e9;   /* Texto principal (verde muy claro) */
--agentia-text-secondary:#a5d6a7;   /* Texto secundario */
--agentia-text-muted:    #558b5a;   /* Texto deshabilitado/muted */
```

### Acento y estado

```css
--agentia-accent:        #4caf50;   /* Acento principal */
--agentia-accent-glow:   rgba(76, 175, 80, 0.3);  /* Glow/sombra de acento */
--agentia-success:       #66bb6a;
--agentia-warning:       #ffa726;
--agentia-error:         #ef5350;
```

---

## Tipografía

### Jerarquía recomendada

```css
/* Títulos y display — tech/bold */
font-family: 'Montserrat', 'Inter', sans-serif;
font-weight: 700 | 800;   /* ExtraBold para headings grandes */

/* Cuerpo de texto — legible */
font-family: 'Inter', 'DM Sans', sans-serif;
font-weight: 400 | 500;

/* Código y datos técnicos */
font-family: 'JetBrains Mono', 'Fira Code', monospace;
```

### Google Fonts (libre, sin costo)
```html
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@700;800&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
```

---

## Estilo Visual General

### Look & feel
- **Dark mode primario** — fondos muy oscuros con tinte verde
- Efectos de **circuito/tech** opcionales (líneas de grid, dots pattern)
- **Glassmorphism** sutil en paneles (backdrop-blur, borde semitransparente)
- Glow verde en elementos activos/hover
- Sin elementos redondeados excesivos — esquinas con `border-radius: 6–10px`

### Qué EVITAR
- Fondo blanco puro (usar solo para documentos/exports)
- Colores azules como primarios (el azul es para canales externos: Facebook, etc.)
- Iconos genéricos sin estilo tech
- Tipografías serif

---

## Tokens CSS completos (pegar en cualquier proyecto)

```css
:root {
  /* Brand */
  --ag-green-dark:    #1a3d1f;
  --ag-green-primary: #2e7d32;
  --ag-green-mid:     #2d6b35;
  --ag-green-light:   #4caf50;
  --ag-gradient:      linear-gradient(135deg, #1a3d1f, #2d7a3a, #4caf50);

  /* Backgrounds */
  --ag-bg:            #080d10;
  --ag-bg-panel:      #0d1a0f;
  --ag-bg-card:       #111f14;
  --ag-bg-elevated:   #1a2e1d;

  /* Borders */
  --ag-border:        rgba(46, 125, 50, 0.2);
  --ag-border-active: rgba(76, 175, 80, 0.5);

  /* Text */
  --ag-text:          #e8f5e9;
  --ag-text-secondary:#a5d6a7;
  --ag-text-muted:    #558b5a;

  /* Accent */
  --ag-accent:        #4caf50;
  --ag-glow:          rgba(76, 175, 80, 0.3);
  --ag-glow-strong:   rgba(76, 175, 80, 0.5);

  /* Status */
  --ag-success:       #66bb6a;
  --ag-warning:       #ffa726;
  --ag-error:         #ef5350;

  /* Typography */
  --ag-font-display:  'Montserrat', 'Inter', sans-serif;
  --ag-font-body:     'Inter', 'DM Sans', sans-serif;
  --ag-font-mono:     'JetBrains Mono', monospace;
}
```

---

## Variantes del logo para código

### Versión texto en UI (cuando no hay imagen)
```tsx
// Header compacto en dark UI
<div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
  <div style={{
    width: 32, height: 32,
    background: 'linear-gradient(135deg, #1a3d1f, #2d7a3a)',
    borderRadius: 8,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    border: '1px solid rgba(76,175,80,0.4)',
    boxShadow: '0 0 10px rgba(76,175,80,0.2)',
  }}>
    <span style={{ color: '#4caf50', fontWeight: 800, fontSize: 16 }}>A</span>
  </div>
  <span style={{ fontFamily: 'Montserrat', fontWeight: 700, color: '#e8f5e9' }}>
    agentia
  </span>
</div>
```

### Versión SVG inline (isotipo simplificado)
```svg
<svg width="32" height="32" viewBox="0 0 32 32" fill="none">
  <rect width="32" height="32" rx="8" fill="url(#ag-grad)"/>
  <path d="M16 6 L26 26 H20 L16 18 L12 26 H6 Z" fill="none" stroke="#4caf50" stroke-width="2"/>
  <line x1="10" y1="20" x2="22" y2="20" stroke="#4caf50" stroke-width="2"/>
  <defs>
    <linearGradient id="ag-grad" x1="0" y1="0" x2="32" y2="32">
      <stop offset="0%" stop-color="#1a3d1f"/>
      <stop offset="100%" stop-color="#2d7a3a"/>
    </linearGradient>
  </defs>
</svg>
```

---

## Instrucciones para Claude Code

Cuando Rodolfo pida crear UI, videos, presentaciones o cualquier material visual de Agentia:

1. **Fondo**: siempre oscuro con tinte verde (`#080d10` o `#0d1a0f`)
2. **Color primario/acento**: verde `#4caf50` o `#2e7d32`
3. **Texto**: verde muy claro `#e8f5e9` sobre fondo oscuro
4. **Logo**: usar imagen `/public/agentia-logo.png` si existe, o el SVG inline de arriba
5. **Tipografía**: Montserrat para títulos, Inter para cuerpo
6. **Estilo**: tech, dark, preciso — NO colorido, NO pastel, NO blanco
7. **Efectos**: glassmorphism sutil, glow verde en hover/active, bordes semitransparentes
