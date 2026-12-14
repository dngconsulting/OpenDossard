import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { UserEntity } from '../users/entities/user.entity';
import { AuthResponseDto, TokensDto } from './dto';
import { UserDelegationEntity } from './entities/user-delegation.entity';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectRepository(UserEntity)
    private userRepository: Repository<UserEntity>,
    @InjectRepository(UserDelegationEntity)
    private delegationRepository: Repository<UserDelegationEntity>,
    private jwtService: JwtService,
    private configService: ConfigService,
  ) {}

  async validateUser(email: string, password: string): Promise<UserEntity | null> {
    const user = await this.findByLoginEmailWithPassword(email);

    if (!user || !user.password) {
      return null;
    }

    const isPasswordValid = bcrypt.compareSync(password, user.password);

    if (!isPasswordValid) {
      return null;
    }

    return user;
  }

  async login(user: UserEntity): Promise<AuthResponseDto> {
    // Trace de la dernière connexion (users backoffice Open Dossard). Ce flow
    // email/password ne concerne pas les users Firebase. `update` ciblé pour ne
    // toucher que cette colonne (pas de re-save du hash ni des autres champs).
    // Best-effort : un échec de cet UPDATE ne doit JAMAIS bloquer une auth
    // valide — on log et on continue.
    try {
      await this.userRepository.update(user.id, { lastLoginAt: new Date() });
    } catch (err) {
      this.logger.warn(
        `Mise à jour de last_login_at échouée pour le user #${user.id} : ` +
          `${err instanceof Error ? err.message : String(err)}`,
      );
    }

    const tokens = await this.generateTokens(user);

    return {
      ...tokens,
      user: await this.toProfileResponse(user),
    };
  }

  async refreshTokens(userId: number, _refreshToken: string): Promise<TokensDto> {
    const user = await this.userRepository.findOne({ where: { id: userId } });

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    // For simplicity, we trust the refresh token if it's valid JWT
    // In production, you'd want to store and validate refresh tokens
    const tokens = await this.generateTokens(user);
    return tokens;
  }

  async logout(_userId: number): Promise<void> {
    // No-op since we don't store refresh tokens in DB
    // In production, you might want to blacklist the token
  }

  async getProfile(userId: number) {
    const user = await this.userRepository.findOne({ where: { id: userId } });

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    return await this.toProfileResponse(user);
  }

  async updateProfile(
    userId: number,
    profile: {
      firstName: string;
      lastName: string;
      phone?: string;
      organisation?: string | null;
    },
  ) {
    const user = await this.userRepository.findOne({ where: { id: userId } });

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    user.firstName = profile.firstName;
    user.lastName = profile.lastName;
    if (profile.phone !== undefined) user.phone = profile.phone;
    if (profile.organisation !== undefined) user.organisation = profile.organisation;
    await this.userRepository.save(user);

    return await this.toProfileResponse(user);
  }

  async changePassword(
    userId: number,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    const user = await this.findWithPassword({ id: userId });

    if (!user || !user.password) {
      throw new UnauthorizedException('User not found');
    }

    const isCurrentValid = bcrypt.compareSync(currentPassword, user.password);
    if (!isCurrentValid) {
      throw new UnauthorizedException('Mot de passe actuel incorrect');
    }

    user.password = bcrypt.hashSync(newPassword, 12);
    await this.userRepository.save(user);
  }

  /**
   * Lookup du login email/password (email exact), avec le hash. Partagé avec la
   * réinitialisation de mot de passe : le compte réinitialisé doit être
   * exactement celui auquel on se connecte ensuite.
   */
  findByLoginEmailWithPassword(email: string): Promise<UserEntity | null> {
    return this.findWithPassword({ email });
  }

  /** `password` est en `select: false` : seuls le login, le changement et la réinitialisation le chargent. */
  private findWithPassword(where: { email: string } | { id: number }): Promise<UserEntity | null> {
    return this.userRepository
      .createQueryBuilder('user')
      .addSelect('user.password')
      .where(where)
      .getOne();
  }

  private async toProfileResponse(user: UserEntity) {
    const delegations = await this.delegationRepository.find({
      where: { userId: user.id },
      order: { fede: 'ASC' },
    });
    return {
      id: user.id,
      // Legacy login = lookup par email → email garanti non-null. L'assertion
      // `!` évite de polluer l'API avec un `null` impossible en pratique sur ce flow.
      email: user.email!,
      firstName: user.firstName,
      lastName: user.lastName,
      roles: user.getRolesArray(),
      phone: user.phone,
      organisation: user.organisation,
      // Liste vide = aucune restriction. Sert au back-office à masquer les
      // actions réservées à une fédération (imports de licences).
      federations: user.federations ?? [],
      // Non vide = le compte est délégué : il gère les comptes Organisateur
      // des clubs de ces fédérations / départements (écran Utilisateurs).
      delegations: delegations.map(d => ({ fede: d.fede, depts: d.depts })),
    };
  }

  private async generateTokens(user: UserEntity): Promise<TokensDto> {
    const payload = {
      sub: user.id,
      email: user.email!,
      roles: user.getRolesArray(),
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(payload, {
        secret: this.configService.getOrThrow('JWT_SECRET'),
        expiresIn: this.configService.get('JWT_ACCESS_EXPIRE', '15m'),
      }),
      this.jwtService.signAsync(payload, {
        secret: this.configService.getOrThrow('JWT_REFRESH_SECRET'),
        expiresIn: this.configService.get('JWT_REFRESH_EXPIRE', '7d'),
      }),
    ]);

    return {
      accessToken,
      refreshToken,
    };
  }
}
