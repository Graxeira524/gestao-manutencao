import { CATEGORY, MATERIAL_STATUS, PRIORITY, STATUS, VALIDATION } from '@/lib/constants'
import type { Category, MaterialStatus, Priority, RequestStatus, ValidationStatus } from '@/lib/types'
import { Badge } from '@/components/ui/misc'

export const StatusBadge = ({ status }: { status: RequestStatus }) => <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>
export const PriorityBadge = ({ priority }: { priority: Priority }) => <Badge tone={PRIORITY[priority].tone}>{PRIORITY[priority].label}</Badge>
export const ValidationBadge = ({ status }: { status: ValidationStatus }) => <Badge tone={VALIDATION[status].tone}>{VALIDATION[status].label}</Badge>
export const MaterialBadge = ({ status }: { status: MaterialStatus }) => <Badge tone={MATERIAL_STATUS[status].tone}>{MATERIAL_STATUS[status].label}</Badge>
export const CategoryLabel = ({ category }: { category: Category }) => <span>{CATEGORY[category]}</span>
