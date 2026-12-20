import React from 'react';
import { Bike, Package, UtensilsCrossed, ShoppingBasket, Wrench, Car, Truck, Pill } from 'lucide-react';

/** The kinds of local work on offer. No company names or logos: showing a brand here would claim an endorsement. */
const workTypes = [
  { hi: 'डिलीवरी पार्टनर', en: 'Delivery partner', Icon: Bike },
  { hi: 'वेयरहाउस और पैकिंग', en: 'Warehouse & packing', Icon: Package },
  { hi: 'रेस्टोरेंट और किचन', en: 'Restaurant & kitchen', Icon: UtensilsCrossed },
  { hi: 'किराना और दुकान', en: 'Grocery & retail', Icon: ShoppingBasket },
  { hi: 'घरेलू सेवाएँ', en: 'Home services', Icon: Wrench },
  { hi: 'ड्राइविंग', en: 'Driving', Icon: Car },
  { hi: 'कूरियर', en: 'Courier', Icon: Truck },
  { hi: 'फ़ार्मेसी और क्लिनिक', en: 'Pharmacy & clinic', Icon: Pill },
];

export const WorkTypesStrip: React.FC = () => {
  return (
    <section className="py-12 sm:py-16 px-4 sm:px-6 bg-gray-50">
      <div className="max-w-5xl mx-auto">
        <p className="text-center text-lg sm:text-xl text-gray-600 mb-8">
          आपके आस-पास ऐसे काम / Jobs like these, near you
        </p>
        <ul className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:justify-center sm:gap-6">
          {workTypes.map(({ hi, en, Icon }) => (
            <li key={en} className="flex items-center gap-3 px-3 py-3 sm:px-5 bg-white rounded-xl border border-gray-100 shadow-sm">
              <Icon className="h-6 w-6 shrink-0 text-blue-600" strokeWidth={1.75} aria-hidden="true" />
              <span className="flex flex-col leading-tight">
                <span className="text-lg font-semibold text-gray-800">{hi}</span>
                <span className="text-base text-gray-600">{en}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};
