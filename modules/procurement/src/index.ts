import { procurementCategoryRoutes } from './sourcing/procurement-category/procurement-category.routes.ts';
import { vendorTypeRoutes } from './vendor/vendor-type/vendor-type.routes.ts';

export function procurementRoutes() {
    return {
        ...procurementCategoryRoutes(),
        ...vendorTypeRoutes(),
    };
}
