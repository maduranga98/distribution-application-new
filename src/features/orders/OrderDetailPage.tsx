import { Link, useParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useOrder } from '../../data/useOrders';
import { useStoreList } from '../../data/useStores';
import { formatDate, formatDateTime } from '../../lib/dates';
import { toLocalMobile } from '../../lib/distributors';
import { t } from '../../lib/i18n';
import { formatQuantity } from '../../lib/units';
import { Card, EmptyState, PageHeader, Spinner } from '../../ui';
import { OrderActions } from './OrderActions';
import { OrderLinesTable } from './OrderLinesTable';
import { OrderStatusBadge } from './OrderStatusBadge';
import { OrderTimeline } from './OrderTimeline';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-2 text-sm">
      <dt className="text-neutral-500">{label}</dt>
      <dd className="min-w-0 break-words text-right text-neutral-900">{children}</dd>
    </div>
  );
}

/** One order: its timeline, lines and the actions this user may take (/orders/:id). */
export function OrderDetailPage() {
  const { id = null } = useParams();
  const session = useReadySession();
  const order = useOrder(session.companyId, id);
  const staff = session.role === 'owner' || session.role === 'manager' || session.role === 'store';
  const stores = useStoreList(staff ? session.companyId : null);

  if (order.status === 'loading') {
    return (
      <div className="flex justify-center py-24">
        <Spinner />
      </div>
    );
  }
  if (order.status === 'error' || order.status === 'missing') {
    return (
      <Card>
        <EmptyState
          title={t('orders.notFound.title')}
          description={order.status === 'error' ? order.message : t('orders.notFound.body')}
          action={
            <Link to="/orders" className="text-sm font-medium text-accent-700 hover:underline">
              {t('orders.backToList')}
            </Link>
          }
        />
      </Card>
    );
  }

  const value = order.value;
  const storeName =
    stores.status === 'ready'
      ? (stores.rows.find((store) => store.id === value.storeId)?.name ?? '')
      : '';

  return (
    <>
      <PageHeader
        title={value.orderNo}
        description={`${value.distributorName}${value.createdAt ? ` · ${formatDateTime(value.createdAt)}` : ''}`}
        actions={
          <>
            <OrderStatusBadge status={value.status} />
            <Link
              to="/orders"
              className="inline-flex h-10 items-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
            >
              {t('common.back')}
            </Link>
          </>
        }
      />
      <div className="mb-4">
        <OrderActions order={value} />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex flex-col gap-4">
          <Card title={t('orders.lines.title')} flush>
            <OrderLinesTable order={value} />
          </Card>

          {value.setDifferences.length > 0 && (
            <Card title={t('orders.differences.title')}>
              <ul className="divide-y divide-neutral-100 text-sm">
                {value.setDifferences.map((line) => {
                  const item = value.items.find((entry) => entry.productId === line.productId);
                  const packSize = item?.packSize ?? 1;
                  const unit = item?.baseUnit ?? 'pcs';
                  return (
                    <li key={line.productId} className="flex justify-between gap-4 py-2">
                      <span>{line.name}</span>
                      <span className="tabular-nums text-amber-700">
                        {t('orders.differences.line', {
                          accepted: formatQuantity(line.qtyAccepted, packSize, unit),
                          set: formatQuantity(line.qtySet, packSize, unit),
                        })}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}

          {value.notes !== '' && (
            <Card title={t('orders.notes.title')}>
              <p className="whitespace-pre-wrap break-words text-sm text-neutral-700">
                {value.notes}
              </p>
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-4">
          <Card title={t('orders.timeline.title')}>
            <OrderTimeline order={value} />
          </Card>
          <Card title={t('orders.details.title')}>
            <dl className="divide-y divide-neutral-100">
              <Row label={t('orders.col.distributor')}>
                {value.distributorName || value.distributorId}
              </Row>
              {storeName !== '' && <Row label={t('orders.details.store')}>{storeName}</Row>}
              {value.vehicleNo !== '' && (
                <Row label={t('orders.details.vehicle')}>{value.vehicleNo}</Row>
              )}
              {value.driverName !== '' && (
                <Row label={t('orders.details.driver')}>{value.driverName}</Row>
              )}
              {value.driverPhone !== '' && (
                <Row label={t('orders.details.driverPhone')}>
                  {toLocalMobile(value.driverPhone)}
                </Row>
              )}
              {value.expectedDate !== '' && (
                <Row label={t('orders.details.expected')}>{formatDate(value.expectedDate)}</Row>
              )}
              {value.dispatchNote !== '' && (
                <Row label={t('orders.details.dispatchNote')}>{value.dispatchNote}</Row>
              )}
              {value.billId && (
                <Row label={t('orders.details.bill')}>
                  <Link to={`/bills/${value.billId}`} className="text-accent-700 hover:underline">
                    {value.billId}
                  </Link>
                </Row>
              )}
              {value.grnId && (
                <Row label={t('orders.details.grn')}>
                  <Link to={`/grn/${value.grnId}`} className="text-accent-700 hover:underline">
                    {t('orders.details.openGrn')}
                  </Link>
                </Row>
              )}
            </dl>
          </Card>
        </div>
      </div>
    </>
  );
}
