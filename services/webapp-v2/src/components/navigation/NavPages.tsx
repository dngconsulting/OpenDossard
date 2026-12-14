'use client';

import { type LucideIcon } from 'lucide-react';
import { Fragment } from 'react';
import { Link, useLocation } from 'react-router-dom';

import type { UserProfile } from '@/api/auth.api';
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import useUserStore from '@/store/UserStore';

type PageItem = {
  name: string;
  url: string;
  icon: LucideIcon;
  requiredRoles?: string[];
  /** Règle de visibilité qui ne tient pas dans une liste de rôles (ex. délégation). */
  visibleTo?: (user: UserProfile | null) => boolean;
  /** Lien hors de l'application (ex. guide sur le site public) : ouvert dans un nouvel onglet. */
  external?: boolean;
  /** Précédé d'un séparateur : l'entrée est mise à part des autres. */
  separated?: boolean;
};

export function NavPages({
  pages,
}: {
  pages: PageItem[];
}) {
  const location = useLocation();
  const { state, isMobile } = useSidebar();
  const user = useUserStore(s => s.user);
  const isCollapsed = !isMobile && state === 'collapsed';

  // Filter pages based on user roles
  const visiblePages = pages.filter(page => {
    if (page.visibleTo) {
      return page.visibleTo(user);
    }
    if (!page.requiredRoles || page.requiredRoles.length === 0) {
      return true;
    }
    if (!user?.roles) {
      return false;
    }
    return page.requiredRoles.some(role => user.roles.includes(role));
  });

  return (
    <SidebarGroup>
      {!isCollapsed && <SidebarGroupLabel>Navigation</SidebarGroupLabel>}
      <SidebarMenu>
        {visiblePages.map(item => {
          const isActive =
            !item.external &&
            (location.pathname === item.url ||
              (item.url !== '/' && location.pathname.startsWith(item.url)));

          const content = (
            <>
              <div className="nav-icon-wrapper shrink-0">
                <item.icon />
              </div>
              {!isCollapsed && <span className="text-sidebar-foreground">{item.name}</span>}
            </>
          );

          const menuButton = (
            <SidebarMenuButton asChild isActive={isActive}>
              {item.external ? (
                <a href={item.url} target="_blank" rel="noopener noreferrer" className="relative">
                  {content}
                </a>
              ) : (
                <Link to={item.url} className="relative">
                  {content}
                </Link>
              )}
            </SidebarMenuButton>
          );

          return (
            <Fragment key={item.name}>
              {item.separated && (
                <li role="separator" aria-hidden className="mx-2 my-2 h-px bg-sidebar-border" />
              )}
              <SidebarMenuItem>
                {isCollapsed ? (
                  <Tooltip>
                    <TooltipTrigger asChild>{menuButton}</TooltipTrigger>
                    <TooltipContent side="right" sideOffset={8}>
                      {item.name}
                    </TooltipContent>
                  </Tooltip>
                ) : (
                  menuButton
                )}
              </SidebarMenuItem>
            </Fragment>
          );
        })}
      </SidebarMenu>
    </SidebarGroup>
  );
}
