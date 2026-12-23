-- migrate:up
-- Hindi names that GeoNames has out of date (Bombay, Bangalore, Allahabad) or missing for large cities. They show in
-- the Hindi page titles and headings (/hi/jobs-in-mumbai). src/data/cities.csv carries the same names.
UPDATE public.cities AS c SET name_hi = v.name_hi
  FROM (VALUES
    ('Mumbai', 'Maharashtra', 'मुंबई'),
    ('Bangalore', 'Karnataka', 'बेंगलुरु'),
    ('Bengaluru', 'Karnataka', 'बेंगलुरु'),
    ('Prayagraj', 'Uttar Pradesh', 'प्रयागराज'),
    ('Rajkot', 'Gujarat', 'राजकोट'),
    ('Howrah', 'West Bengal', 'हावड़ा'),
    ('Kalyan', 'Maharashtra', 'कल्याण'),
    ('Kalyan-Dombivli', 'Maharashtra', 'कल्याण-डोंबिवली'),
    ('Virar', 'Maharashtra', 'विरार'),
    ('Nashik', 'Maharashtra', 'नासिक'),
    ('Solapur', 'Maharashtra', 'सोलापुर')
  ) AS v (name, state, name_hi)
 WHERE c.name = v.name AND c.state = v.state;

-- migrate:down
UPDATE public.cities AS c SET name_hi = v.name_hi
  FROM (VALUES
    ('Mumbai', 'Maharashtra', 'बम्बई'),
    ('Bangalore', 'Karnataka', 'बंगलौर'),
    ('Bengaluru', 'Karnataka', 'बंगलौर'),
    ('Prayagraj', 'Uttar Pradesh', 'इलाहाबाद'),
    ('Rajkot', 'Gujarat', NULL),
    ('Howrah', 'West Bengal', NULL),
    ('Kalyan', 'Maharashtra', NULL),
    ('Kalyan-Dombivli', 'Maharashtra', 'डोंबिवली'),
    ('Virar', 'Maharashtra', NULL),
    ('Nashik', 'Maharashtra', 'नाशीक'),
    ('Solapur', 'Maharashtra', 'सोलापूर')
  ) AS v (name, state, name_hi)
 WHERE c.name = v.name AND c.state = v.state;
