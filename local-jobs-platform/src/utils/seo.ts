/**
 * SEO Utilities for LocalJobs Platform
 * Optimized for Indian job market and regional languages
 */


export interface SEOMetadata {
  title: string;
  description: string;
  keywords: string[];
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  twitterCard?: 'summary' | 'summary_large_image';
  canonical?: string;
  lang?: 'en' | 'hi';
}

/**
 * Generate structured data (JSON-LD) for JobPosting
 */
export function generateJobPostingSchema(job: {
  title: string;
  description: string;
  company: string;
  location: { city: string; area: string };
  salary: { min: number; max: number; type: string };
  datePosted: string;
  employmentType: string;
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    description: job.description,
    hiringOrganization: {
      '@type': 'Organization',
      name: job.company,
    },
    jobLocation: {
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        addressLocality: job.location.area,
        addressRegion: job.location.city,
        addressCountry: 'IN',
      },
    },
    baseSalary: {
      '@type': 'MonetaryAmount',
      currency: 'INR',
      value: {
        '@type': 'QuantitativeValue',
        minValue: job.salary.min,
        maxValue: job.salary.max,
        unitText: job.salary.type,
      },
    },
    datePosted: job.datePosted,
    employmentType: job.employmentType.toUpperCase(),
  };
}

/**
 * Update document head with SEO metadata
 */
export function updateSEO(metadata: SEOMetadata) {
  document.title = metadata.title;

  const metaTags: Record<string, string> = {
    description: metadata.description,
    keywords: metadata.keywords.join(', '),
    'og:title': metadata.ogTitle || metadata.title,
    'og:description': metadata.ogDescription || metadata.description,
    'og:type': 'website',
    'twitter:card': metadata.twitterCard || 'summary',
    'twitter:title': metadata.ogTitle || metadata.title,
    'twitter:description': metadata.ogDescription || metadata.description,
  };

  if (metadata.ogImage) {
    metaTags['og:image'] = metadata.ogImage;
    metaTags['twitter:image'] = metadata.ogImage;
  }

  Object.entries(metaTags).forEach(([name, content]) => {
    const property = name.startsWith('og:') || name.startsWith('twitter:') ? 'property' : 'name';
    let element = document.querySelector(`meta[${property}="${name}"]`) as HTMLMetaElement;

    if (!element) {
      element = document.createElement('meta');
      element.setAttribute(property, name);
      document.head.appendChild(element);
    }

    element.content = content;
  });

  if (metadata.canonical) {
    let linkElement = document.querySelector('link[rel="canonical"]') as HTMLLinkElement;
    if (!linkElement) {
      linkElement = document.createElement('link');
      linkElement.rel = 'canonical';
      document.head.appendChild(linkElement);
    }
    linkElement.href = metadata.canonical;
  }

  if (metadata.lang) {
    document.documentElement.lang = metadata.lang;
  }
}

/**
 * SEO Metadata presets for different pages
 */
export const SEO_PRESETS = {
  jobSearch: (city: string, lang: 'en' | 'hi'): SEOMetadata => ({
    title: lang === 'hi'
      ? `${city} में स्थानीय नौकरियां | LocalJobs`
      : `Jobs in ${city} | LocalJobs`,
    description: lang === 'hi'
      ? `${city} में डिलीवरी, ड्राइवर, हेल्पर और अन्य स्थानीय नौकरियां खोजें.`
      : `Find local jobs in ${city}. Delivery, driver, helper, mechanic and more. Direct employer contact available.`,
    keywords: [
      `jobs in ${city}`,
      `${city} jobs`,
      `delivery jobs ${city}`,
      `driver jobs ${city}`,
      `${city} स्थानीय नौकरी`,
      'local employment',
    ],
    lang,
  }),

  jobPosting: (jobTitle: string, location: string, lang: 'en' | 'hi'): SEOMetadata => ({
    title: lang === 'hi'
      ? `${jobTitle} - ${location} | LocalJobs`
      : `${jobTitle} in ${location} | LocalJobs`,
    description: lang === 'hi'
      ? `${location} में ${jobTitle} की नौकरी उपलब्ध है. अभी आवेदन करें.`
      : `${jobTitle} position available in ${location}. Apply now. Direct employer contact.`,
    keywords: [
      jobTitle,
      `${jobTitle} ${location}`,
      `${jobTitle} jobs`,
      'jobs near me',
      'local jobs',
    ],
    lang,
  }),
};
