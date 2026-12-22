import { BadGatewayException, UnauthorizedException } from '@nestjs/common';
import { HelloAssoConfig } from './helloasso.config';
import { HelloAssoStateStore, OAuthStateEntry } from './helloasso-state.store';
import { HelloAssoOAuthService } from './helloasso-oauth.service';

/**
 * Doublure du store (la vraie classe parle à PostgreSQL, couverte en e2e) :
 * même contrat — usage unique, inconnu → UnauthorizedException.
 */
function makeFakeStore(): HelloAssoStateStore {
  const entries = new Map<string, OAuthStateEntry>();
  return {
    put: (state: string, entry: Omit<OAuthStateEntry, 'createdAt'>) => {
      entries.set(state, { ...entry, createdAt: Date.now() });
      return Promise.resolve();
    },
    consume: (state: string) => {
      const entry = entries.get(state);
      entries.delete(state);
      return entry
        ? Promise.resolve(entry)
        : Promise.reject(new UnauthorizedException('Invalid or expired OAuth state'));
    },
  } as unknown as HelloAssoStateStore;
}

function makeService(): {
  service: HelloAssoOAuthService;
  store: HelloAssoStateStore;
  config: HelloAssoConfig;
} {
  const config = {
    clientId: 'cid',
    clientSecret: 'csecret',
    oauthBaseUrl: 'https://auth.helloasso-sandbox.com',
    apiBaseUrl: 'https://api.helloasso-sandbox.com',
    redirectUri: 'https://test.opendossard.com/api-v2/helloasso/oauth/callback',
    stateTtlSeconds: 600,
    authorizeEndpoint: 'https://auth.helloasso-sandbox.com/authorize',
    tokenEndpoint: 'https://api.helloasso-sandbox.com/oauth2/token',
  } as HelloAssoConfig;
  const store = makeFakeStore();
  const service = new HelloAssoOAuthService(config, store);
  return { service, store, config };
}

describe('HelloAssoOAuthService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('prepareAuthorization', () => {
    it('builds an /authorize URL with all required PKCE+state params', async () => {
      const { service } = makeService();

      const { authorizeUrl, state } = await service.prepareAuthorization({
        userId: 42,
        userEmail: 'test@example.com',
      });

      const url = new URL(authorizeUrl);
      expect(url.origin + url.pathname).toBe('https://auth.helloasso-sandbox.com/authorize');
      expect(url.searchParams.get('client_id')).toBe('cid');
      expect(url.searchParams.get('redirect_uri')).toBe(
        'https://test.opendossard.com/api-v2/helloasso/oauth/callback',
      );
      expect(url.searchParams.get('code_challenge_method')).toBe('S256');
      expect(url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9\-_]+$/);
      expect(url.searchParams.get('state')).toBe(state);
    });

    it('stores (userId, codeVerifier) keyed by the returned state', async () => {
      const { service, store } = makeService();

      const { state } = await service.prepareAuthorization({
        userId: 42,
        userEmail: 'test@example.com',
      });
      const entry = await store.consume(state);

      expect(entry.userId).toBe(42);
      expect(entry.codeVerifier).toMatch(/^[A-Za-z0-9\-._~]+$/);
    });

    it('emits distinct states across calls', async () => {
      const { service } = makeService();
      const a = await service.prepareAuthorization({ userId: 1, userEmail: 'user1@example.com' });
      const b = await service.prepareAuthorization({ userId: 1, userEmail: 'user1@example.com' });
      expect(a.state).not.toBe(b.state);
    });
  });

  describe('consumeCallback', () => {
    it('exchanges code → tokens and returns the organization_slug from HelloAsso', async () => {
      const { service } = makeService();
      const { state } = await service.prepareAuthorization({
        userId: 42,
        userEmail: 'test@example.com',
      });

      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(
        jsonResponse(200, {
          access_token: 'AT',
          refresh_token: 'RT',
          token_type: 'bearer',
          expires_in: 1800,
          organization_slug: 'mon-club-cycliste',
        }),
      );

      const result = await service.consumeCallback({
        code: 'AUTH_CODE',
        state,
      });

      expect(result.userId).toBe(42); // sourcé du state, sert d'audit
      expect(result.organizationSlug).toBe('mon-club-cycliste');
      expect(result.tokens).toEqual({
        accessToken: 'AT',
        refreshToken: 'RT',
        tokenType: 'bearer',
        expiresIn: 1800,
        organizationSlug: 'mon-club-cycliste',
      });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
      expect(calledUrl).toBe('https://api.helloasso-sandbox.com/oauth2/token');
      expect((calledInit as RequestInit).method).toBe('POST');
      expect((calledInit as RequestInit).headers).toMatchObject({
        'Content-Type': 'application/x-www-form-urlencoded',
      });
      const body = new URLSearchParams((calledInit as RequestInit).body as string);
      expect(body.get('grant_type')).toBe('authorization_code');
      expect(body.get('client_id')).toBe('cid');
      expect(body.get('client_secret')).toBe('csecret');
      expect(body.get('code')).toBe('AUTH_CODE');
      expect(body.get('redirect_uri')).toBe(
        'https://test.opendossard.com/api-v2/helloasso/oauth/callback',
      );
      expect(body.get('code_verifier')).toMatch(/^[A-Za-z0-9\-._~]+$/);
    });

    it('rejects unknown / replayed state without calling HelloAsso', async () => {
      const { service } = makeService();
      const fetchSpy = jest.spyOn(global, 'fetch');

      await expect(service.consumeCallback({ code: 'X', state: 'unknown' })).rejects.toThrow();

      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('state is single-use: second callback with same state is rejected', async () => {
      const { service } = makeService();
      const { state } = await service.prepareAuthorization({
        userId: 42,
        userEmail: 'test@example.com',
      });

      jest.spyOn(global, 'fetch').mockResolvedValue(
        jsonResponse(200, {
          access_token: 'AT',
          refresh_token: 'RT',
          token_type: 'bearer',
          expires_in: 1800,
          organization_slug: 'mon-club',
        }),
      );

      await service.consumeCallback({ code: 'X', state });

      await expect(service.consumeCallback({ code: 'X', state })).rejects.toThrow();
    });

    it('rejects with BadGateway if HelloAsso omits organization_slug', async () => {
      const { service } = makeService();
      const { state } = await service.prepareAuthorization({
        userId: 42,
        userEmail: 'test@example.com',
      });

      jest.spyOn(global, 'fetch').mockResolvedValue(
        jsonResponse(200, {
          access_token: 'AT',
          refresh_token: 'RT',
          token_type: 'bearer',
          expires_in: 1800,
          // organization_slug volontairement absent
        }),
      );

      await expect(service.consumeCallback({ code: 'X', state })).rejects.toBeInstanceOf(
        BadGatewayException,
      );
    });

    it('maps HelloAsso 400 to UnauthorizedException', async () => {
      const { service } = makeService();
      const { state } = await service.prepareAuthorization({
        userId: 1,
        userEmail: 'user1@example.com',
      });

      jest
        .spyOn(global, 'fetch')
        .mockResolvedValue(new Response('{"error":"invalid_grant"}', { status: 400 }));

      await expect(service.consumeCallback({ code: 'X', state })).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('maps HelloAsso 5xx to BadGatewayException', async () => {
      const { service } = makeService();
      const { state } = await service.prepareAuthorization({
        userId: 1,
        userEmail: 'user1@example.com',
      });

      jest.spyOn(global, 'fetch').mockResolvedValue(new Response('boom', { status: 503 }));

      await expect(service.consumeCallback({ code: 'X', state })).rejects.toBeInstanceOf(
        BadGatewayException,
      );
    });

    it('maps a network failure to BadGatewayException', async () => {
      const { service } = makeService();
      const { state } = await service.prepareAuthorization({
        userId: 1,
        userEmail: 'user1@example.com',
      });

      jest.spyOn(global, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'));

      await expect(service.consumeCallback({ code: 'X', state })).rejects.toBeInstanceOf(
        BadGatewayException,
      );
    });
  });

  describe('getPartnerAccessToken', () => {
    it('POSTs grant_type=client_credentials and returns the partner access token', async () => {
      const { service } = makeService();

      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(
        jsonResponse(200, {
          access_token: 'PARTNER_AT',
          token_type: 'bearer',
          expires_in: 1800,
        }),
      );

      const token = await service.getPartnerAccessToken();

      expect(token).toBe('PARTNER_AT');

      const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
      expect(calledUrl).toBe('https://api.helloasso-sandbox.com/oauth2/token');
      const body = new URLSearchParams((calledInit as RequestInit).body as string);
      expect(body.get('grant_type')).toBe('client_credentials');
      expect(body.get('client_id')).toBe('cid');
      expect(body.get('client_secret')).toBe('csecret');
      // pas de refresh_token ni de code dans le flux client_credentials
      expect(body.get('refresh_token')).toBeNull();
      expect(body.get('code')).toBeNull();
    });

    it('caches the token and does not refetch within its TTL', async () => {
      const { service } = makeService();

      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(
        jsonResponse(200, {
          access_token: 'PARTNER_AT',
          token_type: 'bearer',
          expires_in: 1800,
        }),
      );

      const first = await service.getPartnerAccessToken();
      const second = await service.getPartnerAccessToken();

      expect(first).toBe('PARTNER_AT');
      expect(second).toBe('PARTNER_AT');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('refetches a fresh token once the cached one is within the expiry margin', async () => {
      const { service } = makeService();

      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          jsonResponse(200, { access_token: 'AT1', token_type: 'bearer', expires_in: 1800 }),
        )
        .mockResolvedValueOnce(
          jsonResponse(200, { access_token: 'AT2', token_type: 'bearer', expires_in: 1800 }),
        );

      const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(0);
      const first = await service.getPartnerAccessToken();

      // 1800s plus tard : au-delà de (expiresIn - marge 60s) → cache invalidé
      nowSpy.mockReturnValue(1_800_000);
      const second = await service.getPartnerAccessToken();

      expect(first).toBe('AT1');
      expect(second).toBe('AT2');
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('refreshAccessToken', () => {
    it('poste grant_type=refresh_token avec les credentials partenaire', async () => {
      const { service } = makeService();
      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(
        jsonResponse(200, {
          access_token: 'AT2',
          refresh_token: 'RT2',
          token_type: 'bearer',
          expires_in: 1800,
        }),
      );

      const tokens = await service.refreshAccessToken('RT1');

      expect(tokens).toEqual({
        accessToken: 'AT2',
        refreshToken: 'RT2',
        tokenType: 'bearer',
        expiresIn: 1800,
        // le grant refresh ne renvoie pas organization_slug (vérifié sandbox 2026-08-22)
        organizationSlug: undefined,
      });

      const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
      expect(calledUrl).toBe('https://api.helloasso-sandbox.com/oauth2/token');
      const body = new URLSearchParams((calledInit as RequestInit).body as string);
      expect(body.get('grant_type')).toBe('refresh_token');
      expect(body.get('refresh_token')).toBe('RT1');
      // vérifié en sandbox 2026-08-22 : HelloAsso accepte ces deux params sur ce grant
      expect(body.get('client_id')).toBe('cid');
      expect(body.get('client_secret')).toBe('csecret');
      // pas de résidu du flux authorization_code
      expect(body.get('code')).toBeNull();
      expect(body.get('code_verifier')).toBeNull();
      expect(body.get('redirect_uri')).toBeNull();
    });

    it('mappe un 400 HelloAsso en UnauthorizedException (token révoqué/consommé)', async () => {
      const { service } = makeService();
      jest.spyOn(global, 'fetch').mockResolvedValue(jsonResponse(400, { error: 'invalid_grant' }));

      await expect(service.refreshAccessToken('RT_MORT')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('mappe un 503 HelloAsso en BadGatewayException', async () => {
      const { service } = makeService();
      jest.spyOn(global, 'fetch').mockResolvedValue(jsonResponse(503, {}));

      await expect(service.refreshAccessToken('RT')).rejects.toBeInstanceOf(BadGatewayException);
    });
  });

  describe('postToken — robustesse réseau', () => {
    it('passe un AbortSignal à fetch pour borner la requête', async () => {
      const { service } = makeService();
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValue(
          jsonResponse(200, { access_token: 'AT', token_type: 'bearer', expires_in: 1800 }),
        );

      await service.getPartnerAccessToken();

      const [, init] = fetchSpy.mock.calls[0];
      expect((init as RequestInit).signal).toBeInstanceOf(AbortSignal);
    });

    it('mappe un timeout réseau en BadGatewayException', async () => {
      const { service } = makeService();
      jest
        .spyOn(global, 'fetch')
        .mockRejectedValue(
          new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
        );

      await expect(service.getPartnerAccessToken()).rejects.toBeInstanceOf(BadGatewayException);
    });
  });
});

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
