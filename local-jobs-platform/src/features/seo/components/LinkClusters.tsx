import React from 'react';
import { Link } from 'react-router-dom';
import type { SeoCluster } from '../api';

/** The page's link clusters (other work in this city, this work in other cities, popular searches), with job counts. */
export const LinkClusters: React.FC<{ clusters: SeoCluster[] }> = ({ clusters }) => {
  if (clusters.length === 0) return null;
  return (
    <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-3">
      {clusters.map((cluster) => (
        <section key={cluster.key} aria-labelledby={`cluster-${cluster.key}`}>
          <h2 id={`cluster-${cluster.key}`} className="text-lg font-semibold text-gray-900">{cluster.title}</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {cluster.links.map((link) => (
              <li key={link.path} className="max-w-full">
                <Link
                  to={link.path}
                  className="inline-flex min-h-[44px] max-w-full items-center gap-2 rounded-full border border-gray-300 bg-white px-4 text-base font-semibold text-gray-800 no-underline hover:border-primary-400 hover:text-primary-700"
                >
                  <span className="truncate">{link.label}</span>
                  {link.count !== undefined && (
                    <span className="shrink-0 rounded-full bg-gray-100 px-2 text-base font-semibold text-gray-700">
                      {link.count.toLocaleString('en-IN')}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};
