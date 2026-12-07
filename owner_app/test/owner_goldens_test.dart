import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:parth_loyalty/auth_helpers.dart';
import 'package:parth_loyalty/owner.dart';

class _GoldenAuthGateway implements OwnerAuthGateway {
  @override
  String? get currentUserId => '0b2dab0b-3800-4c3a-b9f2-2ef84bcc007a';

  @override
  String? get currentUserPhone => null;

  @override
  Future<void> signInWithGoogle() async {}

  @override
  Future<void> signInWithOtp({
    required String phone,
    bool shouldCreateUser = false,
  }) async {}

  @override
  Future<void> signInWithPassword({
    required String email,
    required String password,
  }) async {}

  @override
  Future<void> signOut() async {}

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
  Future<void> verifySmsOtp({
    required String phone,
    required String token,
  }) async {}
}

Future<void> _loadSdkFonts() async {
  const fontDir = r'C:\src\flutter\bin\cache\artifacts\material_fonts';
  if (!Directory(fontDir).existsSync()) return;

  final roboto = FontLoader('Roboto');
  for (final fileName in [
    'roboto-regular.ttf',
    'roboto-medium.ttf',
    'roboto-bold.ttf',
  ]) {
    final file = File('$fontDir\\$fileName');
    if (file.existsSync()) {
      final bytes = await file.readAsBytes();
      roboto.addFont(Future.value(ByteData.sublistView(bytes)));
    }
  }
  await roboto.load();

  final iconsFile = File('$fontDir\\materialicons-regular.otf');
  if (iconsFile.existsSync()) {
    final icons = FontLoader('MaterialIcons');
    final bytes = await iconsFile.readAsBytes();
    icons.addFont(Future.value(ByteData.sublistView(bytes)));
    await icons.load();
  }
}

Widget _goldenApp(Widget child) => ProviderScope(
  overrides: [
    authFlagsProvider.overrideWithValue((email: true, phone: false)),
    authGatewayProvider.overrideWithValue(_GoldenAuthGateway()),
    apiProvider.overrideWithValue(Dio()),
  ],
  child: MaterialApp(
    debugShowCheckedModeBanner: false,
    theme: buildOwnerTheme(),
    home: child,
  ),
);

void main() {
  setUpAll(() async {
    await _loadSdkFonts();
  });

  Future<void> matchPhoneGolden(
    WidgetTester tester,
    Widget child,
    String fileName,
  ) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(_goldenApp(child));
    if (ownerBrandLogoAsset.isNotEmpty) {
      await tester.runAsync(() async {
        final ctx = tester.element(find.byType(MaterialApp));
        await precacheImage(const AssetImage(ownerBrandLogoAsset), ctx);
      });
    }
    await tester.pumpAndSettle();
    await expectLater(
      find.byType(MaterialApp),
      matchesGoldenFile('goldens/$fileName'),
    );
  }

  testWidgets('Golden 390x844: staff sign-in', (tester) async {
    await matchPhoneGolden(tester, const LoginScreen(), 'staff_signin.png');
  });

  testWidgets('Golden 390x844: customer lookup', (tester) async {
    await matchPhoneGolden(
      tester,
      const LookupScreen(),
      'customer_lookup.png',
    );
  });

  testWidgets('Golden 390x844: card with stamps (3 of 5)', (tester) async {
    await matchPhoneGolden(
      tester,
      const CardScreen(
        card: LoyaltyCard(
          id: '00000000-0000-0000-0000-000000000001',
          name: 'Anita',
          stamps: 3,
          required: 5,
          giftReady: false,
          cycle: 1,
        ),
      ),
      'card_stamps.png',
    );
  });

  testWidgets('Golden 390x844: card reward ready (5 of 5)', (tester) async {
    await matchPhoneGolden(
      tester,
      const CardScreen(
        card: LoyaltyCard(
          id: '00000000-0000-4000-8000-000000000001',
          name: 'Anita',
          stamps: 5,
          required: 5,
          giftReady: true,
          cycle: 1,
        ),
      ),
      'card_reward_ready.png',
    );
  });
}
