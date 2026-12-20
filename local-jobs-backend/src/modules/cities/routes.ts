import { Router } from 'express';
import { wrap } from '../../platform/http/respond';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import { citiesQuery } from './schemas';

export const cityRoutes = Router();

cityRoutes.get('/api/public/cities', validate({ query: citiesQuery }), wrap(controller.list));
