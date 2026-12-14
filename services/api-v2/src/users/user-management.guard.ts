import { CanActivate, ExecutionContext, Injectable, createParamDecorator } from '@nestjs/common';

import { AuthorizationService } from '../auth/authorization.service';
import { AuthenticatedUser } from '../auth/types/authenticated-user';
import { UserManagementScope } from '../auth/types/user-management-scope';
import { AuditActor } from './user-audit.log';

/** Qui agit sur les comptes, et sur quel périmètre. */
export interface ManagementAccess {
  actor: AuditActor;
  scope: UserManagementScope;
}

interface RequestWithAccess {
  user: AuthenticatedUser;
  managementAccess?: ManagementAccess;
}

/**
 * Ouvre une route de gestion des comptes au super admin et au délégué, et
 * répond 403 à tout autre compte. Le périmètre résolu est rangé sur la requête
 * et récupéré dans le handler par `@Management()`.
 *
 * C'est un guard (et non un contrôle en tête de handler) pour que le 403 tombe
 * avant la validation du body, comme avec `@Roles`.
 */
@Injectable()
export class UserManagementGuard implements CanActivate {
  constructor(private readonly authorizationService: AuthorizationService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithAccess>();
    const { user } = request;
    const scope = await this.authorizationService.getUserManagementScope(user);
    request.managementAccess = {
      scope,
      actor: {
        id: user.id,
        email: user.email,
        scope: scope === 'ALL' ? 'super-admin' : 'delegate',
      },
    };
    return true;
  }
}

/** Périmètre résolu par `UserManagementGuard`. */
export const Management = createParamDecorator(
  (_data: unknown, context: ExecutionContext): ManagementAccess =>
    context.switchToHttp().getRequest<RequestWithAccess>().managementAccess!,
);
