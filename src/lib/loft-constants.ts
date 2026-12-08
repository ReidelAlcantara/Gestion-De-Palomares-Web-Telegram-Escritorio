// ============================================
// CONSTANTES COMPARTIDAS DEL EQUIPO DEL PALOMAR (V5 Fase A, P8-1)
// ============================================
// Módulo deliberadamente SIN dependencias de servidor (ni db ni
// crypto): lo importan a la vez loft-team.ts (servidor) y el store de
// contexto del cliente. Es el único punto de contacto de la constante
// para que cliente y servidor JAMÁS diverjan en el nombre del header.
// ============================================

/**
 * Header que el cliente envía cuando el usuario autenticado está
 * actuando como cuidador dentro del palomar de un dueño. Lleva el
 * userId del DUEÑO. Sin header (o header = propio userId) → modo OWNER.
 */
export const LOFT_CONTEXT_HEADER = 'X-Palomagest-Loft';
