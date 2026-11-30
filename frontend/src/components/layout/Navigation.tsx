'use client';

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { BookOpen, FileQuestion } from "lucide-react";
import { UserMenu } from "@/components/layout/UserMenu";

export function Navigation() {
  const pathname = usePathname();

  const links = [
    { href: "/courses", label: "Cursos", icon: BookOpen },
    { href: "/quiz-library", label: "Banco de Questões", icon: FileQuestion },
  ];

  return (
    <nav className="bg-violet-600 shadow-sm sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-6 h-14 flex items-center gap-4">
        <Link href="/courses" className="flex items-center mr-4 flex-shrink-0">
          <Image
            src="/logo-lateral.png"
            alt="EduHub"
            width={100}
            height={28}
            className="object-contain brightness-0 invert"
          />
        </Link>

        <div className="flex items-center gap-1">
          {links.map((link) => {
            const Icon = link.icon;
            const isActive = pathname === link.href || pathname.startsWith(link.href + '/');
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-white/20 text-white"
                    : "text-violet-100 hover:text-white hover:bg-white/10"
                }`}
              >
                <Icon className="w-4 h-4" />
                {link.label}
              </Link>
            );
          })}
        </div>

        <div className="ml-auto">
          <UserMenu />
        </div>
      </div>
    </nav>
  );
}
