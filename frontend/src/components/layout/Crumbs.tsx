import Link from 'next/link';
import { Fragment } from 'react';
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList,
  BreadcrumbPage, BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';

export interface Crumb {
  label: string;
  /** sem href = página atual */
  href?: string;
}

/** Trilha de navegação das telas internas do professor (Cursos > Curso > Aula > ...). */
export function Crumbs({ items, className }: { items: Crumb[]; className?: string }) {
  return (
    <Breadcrumb className={className}>
      <BreadcrumbList>
        {items.map((item, index) => (
          <Fragment key={`${item.label}-${index}`}>
            {index > 0 && <BreadcrumbSeparator />}
            <BreadcrumbItem>
              {item.href && index < items.length - 1
                ? <BreadcrumbLink asChild><Link href={item.href}>{item.label}</Link></BreadcrumbLink>
                : <BreadcrumbPage>{item.label}</BreadcrumbPage>}
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
