import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:parth_loyalty/auth_helpers.dart';
import 'package:parth_loyalty/owner.dart';
import 'package:supabase_flutter/supabase_flutter.dart' show AuthException;

class _StubGateway implements OwnerAuthGateway {
  _StubGateway({this.currentUserId});

  @override
  String? currentUserId;

  @override
  String? get currentUserPhone => null;

  Future<void> Function(String email, String password)? onPasswordSignIn;
  Future<void> Function()? onGoogleSignIn;
  int googleSignInCalls = 0;
  int signOutCalls = 0;

  @override
  Future<void> signInWithPassword({
    required String email,
    required String password,
  }) async {
    if (onPasswordSignIn != null) {
      await onPasswordSignIn!(email, password);
    }
  }

  @override
  Future<void> signInWithGoogle() async {
    googleSignInCalls += 1;
    if (onGoogleSignIn != null) {
      await onGoogleSignIn!();
    }
  }

  @override
  Future<void> signInWithOtp({
    required String phone,
    bool shouldCreateUser = false,
  }) async {}

  @override
  Future<void> verifySmsOtp({
    required String phone,
    required String token,
  }) async {}

  @override
  Future<void> updatePassword(String password) async {}

  @override
  Future<void> updatePhone(String phone) async {}

  @override
  Future<void> verifyPhoneChangeOtp({
    required String phone,
    required String token,
  }) async {}

  @override
  Future<void> signOut() async {
    signOutCalls += 1;
  }
}

class _StubAdapter implements HttpClientAdapter {
  _StubAdapter(this.handler);

  final Future<ResponseBody> Function(RequestOptions options) handler;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) => handler(options);

  @override
  void close({bool force = false}) {}
}

ResponseBody _jsonResponse(Map<String, dynamic> body, {int status = 200}) =>
    ResponseBody.fromString(
      jsonEncode(body),
      status,
      headers: {
        Headers.contentTypeHeader: ['application/json'],
      },
    );

Widget _app({
  required Widget child,
  OwnerAuthGateway? gateway,
  Dio? dio,
  MediaQueryData? mediaQuery,
}) {
  final wrapped = MaterialApp(theme: buildOwnerTheme(), home: child);
  return ProviderScope(
    overrides: [
      authFlagsProvider.overrideWithValue((email: true, phone: false)),
      authGatewayProvider.overrideWithValue(gateway ?? _StubGateway()),
      if (dio != null) apiProvider.overrideWithValue(dio),
    ],
    child: mediaQuery != null
        ? MediaQuery(data: mediaQuery, child: wrapped)
        : wrapped,
  );
}

void main() {
  group('Redesigned screens with OWNER_PHONE_LOGIN=false', () {
    testWidgets(
      'Email sign-in shows wordmark, heading, labeled inputs, plum Sign in button, inline loading and errors',
      (tester) async {
        final gateway = _StubGateway();
        final gate = Completer<void>();
        var attempts = 0;
        gateway.onPasswordSignIn = (_, _) {
          attempts += 1;
          if (attempts == 1) {
            return gate.future;
          }
          throw const AuthException('Invalid login credentials');
        };

        await tester.pumpWidget(_app(child: const LoginScreen(), gateway: gateway));

        expect(find.text('Parth Vastra'), findsOneWidget);
        expect(find.text('Staff sign in'), findsOneWidget);
        expect(find.text('Email'), findsOneWidget);
        expect(find.text('Password'), findsOneWidget);
        expect(find.text('Sign in'), findsOneWidget);
        expect(find.text('Continue with Google'), findsOneWidget);
        expect(find.text('Mobile'), findsNothing);
        expect(ownerOAuthRedirectUrl, 'com.parthfashion.owner://login-callback');

        final buttonRect = tester.getRect(
          find.byKey(const ValueKey('email_signin_button')),
        );
        expect(buttonRect.height, greaterThanOrEqualTo(48));

        // Inline loading indicator on submit
        await tester.enterText(
          find.byKey(const ValueKey('email_input')),
          'staff@parthfashion.in',
        );
        await tester.enterText(
          find.byKey(const ValueKey('password_input')),
          'secret1234',
        );
        await tester.tap(find.byKey(const ValueKey('email_signin_button')));
        await tester.pump();
        expect(find.text('Signing in…'), findsOneWidget);
        expect(find.byType(CircularProgressIndicator), findsOneWidget);

        gate.complete();
        await tester.pumpAndSettle();

        // Inline error on invalid credentials
        await tester.tap(find.byKey(const ValueKey('email_signin_button')));
        await tester.pumpAndSettle();
        expect(find.text('Invalid login credentials'), findsOneWidget);

        // Continue with Google action & disabled state while pending
        final googleGate = Completer<void>();
        gateway.onGoogleSignIn = () => googleGate.future;
        await tester.tap(find.byKey(const ValueKey('google_signin_button')));
        await tester.pump();
        expect(gateway.googleSignInCalls, 1);
        expect(find.text('Opening Google…'), findsOneWidget);
        googleGate.complete();
        await tester.pumpAndSettle();
        expect(find.text('Continue with Google'), findsOneWidget);
      },
    );

    testWidgets(
      'VerifyAccessScreen allows verified owner and clears non-owner session with owner-only message',
      (tester) async {
        final okGateway = _StubGateway(
          currentUserId: '0b2dab0b-3800-4c3a-b9f2-2ef84bcc007a',
        );
        var verified = false;
        final okDio = Dio();
        okDio.httpClientAdapter = _StubAdapter((options) async {
          expect(options.path, '/owner/me');
          return _jsonResponse({
            'ok': true,
            'user_id': '0b2dab0b-3800-4c3a-b9f2-2ef84bcc007a',
            'store_slug': 'parth-fashion',
          });
        });

        await tester.pumpWidget(
          _app(
            gateway: okGateway,
            dio: okDio,
            child: VerifyAccessScreen(onVerified: () => verified = true),
          ),
        );
        await tester.pumpAndSettle();
        expect(verified, isTrue);
        expect(okGateway.signOutCalls, 0);

        // Non-owner Google account gets 403 -> clears session & sets LoginScreen notice
        final deniedGateway = _StubGateway(currentUserId: 'other-user-id');
        final deniedDio = Dio();
        deniedDio.httpClientAdapter = _StubAdapter(
          (_) async => _jsonResponse({
            'error': 'not_staff',
            'message': ownerOnlyMessage,
          }, status: 403),
        );
        final notice = ValueNotifier<String?>(null);
        addTearDown(notice.dispose);

        await tester.pumpWidget(
          ProviderScope(
            key: UniqueKey(),
            overrides: [
              authFlagsProvider.overrideWithValue((email: true, phone: false)),
              authGatewayProvider.overrideWithValue(deniedGateway),
              apiProvider.overrideWithValue(deniedDio),
              authNoticeProvider.overrideWithValue(notice),
            ],
            child: MaterialApp(
              theme: buildOwnerTheme(),
              home: const VerifyAccessScreen(),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(deniedGateway.signOutCalls, 1);
        expect(notice.value, 'This app is for the store owner only.');

        // LoginScreen displays the notice inline when redirected back
        await tester.pumpWidget(
          ProviderScope(
            key: UniqueKey(),
            overrides: [
              authFlagsProvider.overrideWithValue((email: true, phone: false)),
              authGatewayProvider.overrideWithValue(deniedGateway),
              authNoticeProvider.overrideWithValue(notice),
            ],
            child: MaterialApp(
              theme: buildOwnerTheme(),
              home: const LoginScreen(),
            ),
          ),
        );
        expect(
          find.text('This app is for the store owner only.'),
          findsOneWidget,
        );

        // 401 on /owner/me clears session with session-expired message
        final expiredGateway = _StubGateway(currentUserId: 'expired-user-id');
        final expiredDio = Dio();
        expiredDio.httpClientAdapter = _StubAdapter(
          (_) async => _jsonResponse({
            'error': 'unauthorized',
            'message': 'Sign in to continue',
          }, status: 401),
        );
        notice.value = null;
        await tester.pumpWidget(
          ProviderScope(
            key: UniqueKey(),
            overrides: [
              authFlagsProvider.overrideWithValue((email: true, phone: false)),
              authGatewayProvider.overrideWithValue(expiredGateway),
              apiProvider.overrideWithValue(expiredDio),
              authNoticeProvider.overrideWithValue(notice),
            ],
            child: MaterialApp(
              theme: buildOwnerTheme(),
              home: const VerifyAccessScreen(),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(expiredGateway.signOutCalls, 1);
        expect(notice.value, 'Your session expired. Sign in again.');

        // 404 on /owner/me (e.g. API deploy pending) shows updating message, never 'Code not found'
        final updatingGateway = _StubGateway(currentUserId: 'owner-id');
        final updatingDio = Dio();
        updatingDio.httpClientAdapter = _StubAdapter(
          (_) async => _jsonResponse({
            'error': 'not_found',
            'message': 'Route not found',
          }, status: 404),
        );
        notice.value = null;
        await tester.pumpWidget(
          ProviderScope(
            key: UniqueKey(),
            overrides: [
              authFlagsProvider.overrideWithValue((email: true, phone: false)),
              authGatewayProvider.overrideWithValue(updatingGateway),
              apiProvider.overrideWithValue(updatingDio),
              authNoticeProvider.overrideWithValue(notice),
            ],
            child: MaterialApp(
              theme: buildOwnerTheme(),
              home: const VerifyAccessScreen(),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(updatingGateway.signOutCalls, 0);
        expect(
          find.text('Server is updating, try again in a minute'),
          findsOneWidget,
        );
        expect(find.text('Code not found'), findsNothing);

        // Network/timeout errors on /owner/me also show updating message, never 'Code not found'
        final timeoutGateway = _StubGateway(currentUserId: 'owner-id');
        final timeoutDio = Dio();
        timeoutDio.httpClientAdapter = _StubAdapter((options) async {
          throw DioException.connectionTimeout(
            requestOptions: options,
            timeout: const Duration(seconds: 5),
          );
        });
        await tester.pumpWidget(
          ProviderScope(
            key: UniqueKey(),
            overrides: [
              authFlagsProvider.overrideWithValue((email: true, phone: false)),
              authGatewayProvider.overrideWithValue(timeoutGateway),
              apiProvider.overrideWithValue(timeoutDio),
              authNoticeProvider.overrideWithValue(notice),
            ],
            child: MaterialApp(
              theme: buildOwnerTheme(),
              home: const VerifyAccessScreen(),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(timeoutGateway.signOutCalls, 0);
        expect(
          find.text('Server is updating, try again in a minute'),
          findsOneWidget,
        );
        expect(find.text('Code not found'), findsNothing);
      },
    );

    testWidgets(
      'Customer lookup formats 123 456 visually, preserves paste and leading zeros without spaces, and keeps Find card reachable with keyboard open',
      (tester) async {
        tester.view.physicalSize = const Size(360, 640);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.reset);

        Map<String, dynamic>? submittedPayload;
        final dio = Dio();
        dio.httpClientAdapter = _StubAdapter((options) async {
          submittedPayload = Map<String, dynamic>.from(options.data as Map);
          return _jsonResponse({
            'card_id': '00000000-0000-0000-0000-000000000001',
            'customer_name': 'Anita',
            'stamps': 3,
            'stamps_required': 5,
            'gift_ready': false,
            'cycle': 1,
          }, status: 404);
        });

        await tester.pumpWidget(
          _app(
            child: const LookupScreen(),
            dio: dio,
            mediaQuery: const MediaQueryData(
              size: Size(360, 640),
              viewInsets: EdgeInsets.only(bottom: 280),
            ),
          ),
        );

        expect(find.text('Find a customer'), findsOneWidget);
        expect(
          find.text('Enter the customer’s 6-digit pass code.'),
          findsOneWidget,
        );

        final fieldFinder = find.byKey(const ValueKey('customer_code_input'));
        final field = tester.widget<TextField>(fieldFinder);
        final controller = field.controller! as GroupedCodeController;

        // Simulate pasting a grouped code with leading zero and spaces
        await tester.enterText(fieldFinder, '012 345');
        await tester.pump();
        expect(controller.text, '012345');

        final span = controller.buildTextSpan(
          context: tester.element(fieldFinder),
          style: const TextStyle(fontSize: 34, letterSpacing: 4),
          withComposing: false,
        );
        expect(span.toPlainText(), '012345');
        expect(span.children, hasLength(3));
        final thirdDigitStyle = (span.children![1] as TextSpan).style!;
        expect(thirdDigitStyle.letterSpacing, greaterThan(16));

        // Verify Find card is visible above keyboard and submits unspaced digits
        final submitFinder = find.byKey(const ValueKey('lookup_submit_button'));
        final submitRect = tester.getRect(submitFinder);
        expect(submitRect.height, greaterThanOrEqualTo(48));
        expect(submitRect.bottom, lessThanOrEqualTo(640 - 280));

        await tester.tap(submitFinder);
        await tester.pumpAndSettle();
        expect(submittedPayload, {'code': '012345'});
        expect(find.text('Code not found'), findsOneWidget);
      },
    );

    testWidgets(
      'CardScreen highlights stamp count, renders required slots, and toggles primary Mark redeemed when ready',
      (tester) async {
        final completer = Completer<ResponseBody>();
        var callCount = 0;
        final dio = Dio();
        dio.httpClientAdapter = _StubAdapter((options) async {
          callCount += 1;
          if (callCount == 1) {
            return completer.future;
          }
          if (options.path.endsWith('/stamp')) {
            return _jsonResponse({
              'card_id': '00000000-0000-0000-0000-000000000001',
              'customer_name': 'Anita',
              'stamps': 5,
              'stamps_required': 5,
              'gift_ready': true,
              'cycle': 1,
            });
          }
          return _jsonResponse({
            'card_id': '00000000-0000-0000-0000-000000000001',
            'customer_name': 'Anita',
            'stamps': 0,
            'stamps_required': 5,
            'gift_ready': false,
            'cycle': 2,
          });
        });

        await tester.pumpWidget(
          _app(
            dio: dio,
            child: const CardScreen(
              card: LoyaltyCard(
                id: '00000000-0000-0000-0000-000000000001',
                name: 'Anita',
                stamps: 3,
                required: 5,
                giftReady: false,
                cycle: 1,
              ),
            ),
          ),
        );

        expect(find.text('3 / 5'), findsOneWidget);
        expect(find.text('Stamps collected'), findsOneWidget);
        for (var i = 0; i < 5; i++) {
          expect(find.byKey(ValueKey('stamp_slot_$i')), findsOneWidget);
        }
        expect(find.text('Add stamp'), findsOneWidget);
        expect(find.text('Undo last stamp'), findsOneWidget);

        // Loading and disabled state while stamp request is in flight
        await tester.tap(find.byKey(const ValueKey('card_primary_action')));
        await tester.pump();
        expect(find.text('Updating…'), findsOneWidget);
        final undoButton = tester.widget<OutlinedButton>(
          find.byKey(const ValueKey('card_undo_action')),
        );
        expect(undoButton.onPressed, isNull);

        completer.complete(
          _jsonResponse({
            'card_id': '00000000-0000-0000-0000-000000000001',
            'customer_name': 'Anita',
            'stamps': 4,
            'stamps_required': 5,
            'gift_ready': false,
            'cycle': 1,
          }),
        );
        await tester.pumpAndSettle();
        expect(find.text('4 / 5'), findsOneWidget);

        // Fifth stamp transitions primary action to Mark redeemed
        await tester.tap(find.byKey(const ValueKey('card_primary_action')));
        await tester.pumpAndSettle();
        expect(find.text('5 / 5'), findsOneWidget);
        expect(find.text('Gift ready to redeem'), findsOneWidget);
        expect(find.text('Mark redeemed'), findsOneWidget);
        expect(find.text('Add stamp'), findsNothing);
        expect(find.text('Undo last stamp'), findsOneWidget);
      },
    );

    testWidgets(
      'CardScreen hides Undo last stamp when count is 0 and surfaces request errors inline',
      (tester) async {
        final dio = Dio();
        dio.httpClientAdapter = _StubAdapter(
          (_) async => _jsonResponse({'message': 'Database busy'}, status: 500),
        );

        await tester.pumpWidget(
          _app(
            dio: dio,
            child: const CardScreen(
              card: LoyaltyCard(
                id: '00000000-0000-0000-0000-000000000001',
                name: 'Anita',
                stamps: 0,
                required: 5,
                giftReady: false,
                cycle: 2,
              ),
            ),
          ),
        );

        expect(find.text('0 / 5'), findsOneWidget);
        expect(find.byKey(const ValueKey('card_undo_action')), findsNothing);

        await tester.tap(find.byKey(const ValueKey('card_primary_action')));
        await tester.pumpAndSettle();
        expect(
          find.text('Server error. Try again in a moment.'),
          findsOneWidget,
        );
        expect(find.byKey(const ValueKey('card_retry_action')), findsOneWidget);
      },
    );

    testWidgets(
      'Screens remain readable without clipping or overflow at 320px width and 200% text scaling',
      (tester) async {
        tester.view.physicalSize = const Size(320, 640);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.reset);

        for (final screen in [
          const LoginScreen(),
          const LookupScreen(),
          const CardScreen(
            card: LoyaltyCard(
              id: '00000000-0000-0000-0000-000000000001',
              name: 'Anita Sharma',
              stamps: 5,
              required: 5,
              giftReady: true,
              cycle: 1,
            ),
          ),
        ]) {
          await tester.pumpWidget(
            _app(
              child: screen,
              mediaQuery: const MediaQueryData(
                size: Size(320, 640),
                textScaler: TextScaler.linear(2.0),
              ),
            ),
          );
          await tester.pumpAndSettle();
          expect(find.byType(ParthVastraBrand), findsWidgets);
        }
      },
    );
  });
}
