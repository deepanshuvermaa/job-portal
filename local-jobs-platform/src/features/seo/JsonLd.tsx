import React from 'react';

/** Structured data for search engines and answer engines. `<` is escaped so no text can close the script element. */
export const JsonLd: React.FC<{ data: object }> = ({ data }) => (
  <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\u003c') }} />
);
