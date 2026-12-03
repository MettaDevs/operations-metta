import { procurementCategoryRoutes } from './sourcing/procurement-category/procurement-category.routes.ts';

export function procurementRoutes() {
    return {
        ...procurementCategoryRoutes(),
    };
}
