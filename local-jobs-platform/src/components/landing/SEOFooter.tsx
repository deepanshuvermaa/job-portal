import React from 'react';
import { Link } from 'react-router-dom';
import { Briefcase } from 'lucide-react';

const footerLinkClass = 'text-sm text-gray-400 hover:text-white cursor-pointer transition-colors no-underline';

const footerColumns: { title: string; links: { label: string; to: string }[] }[] = [
  {
    title: 'Popular Cities',
    links: [
      'Delhi', 'Mumbai', 'Bangalore', 'Hyderabad', 'Chennai',
      'Kolkata', 'Pune', 'Jaipur', 'Lucknow', 'Ahmedabad',
    ].map((city) => ({ label: city, to: `/jobs?city=${encodeURIComponent(city)}` })),
  },
  {
    title: 'Job Categories',
    links: [
      { label: 'Delivery Jobs', to: '/jobs?category=delivery' },
      { label: 'Driver Jobs', to: '/jobs?category=driver' },
      { label: 'Helper Jobs', to: '/jobs?category=helper' },
      { label: 'Mechanic Jobs', to: '/jobs?category=mechanic' },
      { label: 'Cook Jobs', to: '/jobs?category=cook' },
      { label: 'Security Guard Jobs', to: '/jobs?category=security' },
      { label: 'Sales Jobs', to: '/jobs?category=sales' },
      { label: 'Electrician Jobs', to: '/jobs?category=electrician' },
    ],
  },
  {
    title: 'For Workers',
    links: [
      { label: 'Find Jobs', to: '/jobs' },
      { label: 'Create Profile', to: '/auth/phone' },
      { label: 'Job Alerts', to: '/auth/phone?next=%2Fworker%2Fjob-alerts' },
      { label: 'Salary Guide', to: '/jobs' },
    ],
  },
  {
    title: 'For Employers',
    links: [
      { label: 'Post a Job', to: '/auth/phone?redirect=%2Femployer%2Fpost-job' },
      { label: 'Browse Workers', to: '/auth/phone?redirect=%2Femployer%2Fbrowse-workers' },
      { label: 'Pricing', to: '/pricing' },
      { label: 'Templates', to: '/auth/phone?redirect=%2Femployer%2Ftemplates' },
    ],
  },
];

export const SEOFooter: React.FC = () => {
  return (
    <footer className="bg-gray-900 text-gray-300 pt-12 sm:pt-16 pb-8 px-4 sm:px-6">
      <div className="max-w-5xl mx-auto">
        {/* Top section */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 mb-10">
          {footerColumns.map(({ title, links }) => (
            <div key={title}>
              <h4 className="text-base font-bold text-white mb-4">{title}</h4>
              <ul className="space-y-2">
                {links.map((link) => (
                  <li key={link.label}>
                    <Link to={link.to} className={footerLinkClass}>
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* Divider */}
        <div className="border-t border-gray-800 pt-8">
          <div className="flex flex-col md:flex-row justify-between items-center gap-6">
            <div className="flex items-center gap-3">
              <Briefcase className="w-7 h-7 text-blue-400" />
              <span className="text-2xl font-bold text-white">LocalJobs</span>
            </div>
            <div className="text-center md:text-right">
              <p className="text-lg text-gray-400">
                स्थानीय कामगारों को स्थानीय नौकरियों से जोड़ना
              </p>
              <p className="text-base text-gray-500 mt-1">
                Connecting local workers with local jobs
              </p>
              <p className="text-sm text-gray-600 mt-3">&copy; 2026 LocalJobs. All rights reserved.</p>
              <div className="flex justify-center md:justify-end gap-4 mt-2 text-sm text-gray-400">
                <Link to="/refund-policy" className="hover:text-white no-underline">Refund</Link>
                <Link to="/grievance" className="hover:text-white no-underline">Grievance</Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
};
