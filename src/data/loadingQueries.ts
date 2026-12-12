import { Timestamp, collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { endOfDayColombo, startOfDayColombo } from '../lib/dates';
import { parseStockMovement, type StockMovement } from '../lib/productHistory';

/** Most sale movements read for one vehicle on one day. */
export const SALES_LIMIT = 2000;

/**
 * The sale movements that left one vehicle on one day (YYYY-MM-DD, Colombo),
 * for "Fill from yesterday's sales". A distributor's query names its own id,
 * which the rules require. Needs the (distributorId, fromLocation, type,
 * createdAt) index.
 */
export async function fetchVehicleSales(params: {
  companyId: string;
  distributorId: string;
  vehicleId: string;
  date: string;
}): Promise<StockMovement[]> {
  const { companyId, distributorId, vehicleId, date } = params;
  const snapshot = await getDocs(
    query(
      collection(db, 'companies', companyId, 'stockMovements'),
      where('distributorId', '==', distributorId),
      where('fromLocation', '==', vehicleId),
      where('type', '==', 'sale'),
      where('createdAt', '>=', Timestamp.fromDate(startOfDayColombo(date))),
      where('createdAt', '<=', Timestamp.fromDate(endOfDayColombo(date))),
    ),
  );
  return snapshot.docs.slice(0, SALES_LIMIT).map((item) => parseStockMovement(item.id, item.data()));
}
