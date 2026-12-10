import { useEffect } from 'react';

// Sidans titel i fliken, så att skärmläsare och historik visar var man är (WCAG 2.4.2)
export function useTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} – ArcadaTube` : 'ArcadaTube';
  }, [title]);
}
