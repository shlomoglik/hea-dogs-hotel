import { expect, test } from '@playwright/test';
import { capture, labels, login, open, selectMixedBreed, enterDogAge } from './helpers';
import { genders } from '../../src/lib/boarding/model';

for (const lang of ['he', 'en'] as const)
  for (const mobile of [false, true]) {
    const variant = lang + '-' + (mobile ? 'mobile' : 'desktop');
    test(
      'select, save and reopen a dog from home · ' + variant,
      async ({ browser }) => {
        const { page, context, failures } = await open(browser, lang, mobile);
        const t = labels(lang);
        const other = labels(lang === 'he' ? 'en' : 'he');
        await login(page, lang, 'demo-dog-select-' + variant);
        await page
          .getByRole('link', { name: t('addDog'), exact: true })
          .click();
        await page.getByLabel(t('dogName')).fill('Sage');
        await selectMixedBreed(page, lang);
        await enterDogAge(page, lang, '4');
        const choice = page.getByRole('combobox', {
          name: t('dogGender'),
          exact: true,
        });
        const list = page.getByRole('listbox', {
          name: t('dogGender'),
          exact: true,
        });
        const add = page.getByRole('button', {
          name: t('addDog'),
          exact: true,
        });
        const error = page.locator('form').getByRole('alert');
        await expect(choice).toHaveAttribute('aria-required', 'true');
        await expect(choice).toHaveText(t('select'));
        if (!mobile) {
          await page.keyboard.press('Tab');
          await expect(choice).toBeFocused();
          await page.keyboard.press('Tab');
          await expect(
            page.getByLabel(t('dogPhysicalDescription')),
          ).toBeFocused();
          await page.keyboard.press('Shift+Tab');
          await expect(choice).toBeFocused();
        }
        await add.click();
        await expect(choice).toBeFocused();
        await expect(choice).toHaveAttribute('aria-invalid', 'true');
        await expect(choice).toHaveAccessibleDescription(
          t('invalidDogDetails'),
        );
        await expect(error).toBeInViewport({ ratio: 1 });
        await capture(page, variant + '-dog-required');

        const before = await choice.boundingBox();
        await choice.press('Enter');
        await expect(list.getByRole('option')).toHaveText([
          t('select'),
          ...genders.map(t),
        ]);
        await expect(list).toHaveCSS(
          'direction',
          lang === 'he' ? 'rtl' : 'ltr',
        );
        await page.keyboard.press('ArrowDown');
        await expect(
          list.getByRole('option', { name: t('Male'), exact: true }),
        ).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(list).toHaveCount(0);
        await expect(choice).toBeFocused();
        await expect(choice).toHaveText(t('select'));
        expect(await choice.boundingBox()).toEqual(before);

        if (mobile) await choice.tap();
        else await choice.press('ArrowDown');
        const selected = list.getByRole('option', {
          name: t('SpayedFemale'),
          exact: true,
        });
        if (mobile) await selected.tap();
        else {
          await page.keyboard.press('End');
          await expect(selected).toBeFocused();
          await page.keyboard.press('Enter');
        }
        await expect(choice).toHaveText(t('SpayedFemale'));
        await expect(choice).toBeFocused();
        await expect(error).toHaveCount(0);
        await page
          .getByRole('heading', { name: t('dog'), exact: true })
          .click();
        await choice.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await capture(page, variant + '-dog-selection');

        const position = await choice.boundingBox();
        if (mobile) await choice.tap();
        else await choice.press('Space');
        await expect(selected).toHaveAttribute('aria-selected', 'true');
        await expect(selected).toBeFocused();
        await expect(list).toBeInViewport({ ratio: 1 });
        await capture(page, variant + '-dog-options');
        await page.keyboard.press('Escape');
        await expect(choice).toBeFocused();
        expect(await choice.boundingBox()).toEqual(position);
        const note = 'Short walks · טיול קצר';
        await page.getByLabel(t('care')).fill(note);
        await page.getByRole('button', { name: t('language') }).click();
        await expect(page.locator('html')).toHaveAttribute(
          'dir',
          lang === 'he' ? 'ltr' : 'rtl',
        );
        await expect(
          page.getByRole('combobox', { name: other('dogGender') }),
        ).toHaveText(other('SpayedFemale'));
        await expect(page.getByLabel(other('dogName'))).toHaveValue('Sage');
        await expect(page.locator('input[name=dogBread]')).toHaveValue(
          lang === 'he' ? 'מעורב' : 'Mixed breed',
        );
        await expect(page.getByRole('button', { name: other('dogAge') + ':' })).toContainText('4');
        await expect(page.getByLabel(other('care'))).toHaveValue(note);
        await page.getByRole('button', { name: other('language') }).click();

        const create = page.waitForRequest('**/api/dogs/create');
        await add.click();
        expect((await create).postDataJSON()[0].dogGender).toBe('SpayedFemale');
        const card = page.getByRole('link', { name: /Sage/ });
        await card.click();
        await expect(choice).toHaveText(t('SpayedFemale'));
        const save = page.getByRole('button', { name: t('save'), exact: true });
        await choice.press('Enter');
        await page.keyboard.press('Home');
        await page.keyboard.press('Enter');
        await expect(choice).toHaveText(t('select'));
        await save.click();
        await expect(choice).toBeFocused();
        await expect(choice).toHaveAttribute('aria-invalid', 'true');
        await choice.click();
        await list
          .getByRole('option', { name: t('NeuteredMale'), exact: true })
          .click();
        const update = page.waitForRequest('**/api/dogs/update');
        await expect(error).toHaveCount(0);
        await save.click();
        expect((await update).postDataJSON().dogGender).toBe('NeuteredMale');
        await expect(card).toBeVisible();
        await page.reload();
        await card.click();
        await expect(choice).toHaveText(t('NeuteredMale'));
        await expect(page.getByLabel(t('care'))).toHaveValue(note);
        await choice.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await capture(page, variant + '-dog-reopened');
        if (mobile) {
          await page.setViewportSize({ width: 568, height: 320 });
          await choice.evaluate((el) => el.scrollIntoView({ block: 'center' }));
          // A short viewport puts the menu over the trigger. Opening and
          // dismissing it must never commit the option under the tap.
          const box = await choice.boundingBox();
          if (!box) throw new Error('Missing dog profile choice');
          await page.touchscreen.tap(
            box.x + box.width / 2,
            box.y + box.height / 2,
          );
          await expect(list).toBeInViewport({ ratio: 1 });
          await expect(list.getByRole('option', { selected: true })).toHaveText(
            t('NeuteredMale'),
          );
          await capture(page, variant + '-dog-landscape');
          await page.keyboard.press('Escape');
          await expect(choice).toBeFocused();
          await expect(choice).toHaveText(t('NeuteredMale'));
          expect(await choice.boundingBox()).toEqual(box);
        }
        expect(failures).toEqual([]);
        await context.close();
      },
    );
  }
