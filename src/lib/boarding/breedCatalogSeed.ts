import { breedCatalogSchema } from './breedCatalog';

// Existing HEA dog mark. The picker can use it for a placeholder or a failed
// local thumbnail, without requesting an image from a breed provider.
export const breedCatalogPlaceholderPath = '/hea.svg';

const thumbnail = { kind: 'placeholder' } as const;

export const breedCatalogSeed = breedCatalogSchema.parse({
  version: 1,
  breeds: [
    {
      id: 'breed-beagle',
      names: {
        en: { label: 'Beagle', aliases: [] },
        he: { label: 'ביגל', aliases: ['ביגאל'] },
      },
      thumbnail,
    },
    {
      id: 'breed-dachshund',
      names: {
        en: { label: 'Dachshund', aliases: ['Doxie', 'Sausage dog'] },
        he: { label: 'תחש', aliases: ['דקל', 'דאקל', 'כלב נקניק'] },
      },
      thumbnail,
    },
    {
      id: 'breed-french-bulldog',
      names: {
        en: { label: 'French Bulldog', aliases: ['Frenchie'] },
        he: { label: 'בולדוג צרפתי', aliases: ['פרנצ׳י', 'בול דוג צרפתי'] },
      },
      thumbnail,
    },
    {
      id: 'breed-german-shepherd',
      names: {
        en: {
          label: 'German Shepherd Dog',
          aliases: ['German Shepherd', 'GSD', 'Alsatian'],
        },
        he: { label: 'רועה גרמני', aliases: ['כלב רועים גרמני'] },
      },
      thumbnail,
    },
    {
      id: 'breed-golden-retriever',
      names: {
        en: { label: 'Golden Retriever', aliases: ['Golden'] },
        he: { label: 'גולדן רטריבר', aliases: ['גולדן'] },
      },
      thumbnail,
    },
    {
      id: 'breed-labrador-retriever',
      names: {
        en: { label: 'Labrador Retriever', aliases: ['Labrador', 'Lab'] },
        he: { label: 'לברדור רטריבר', aliases: ['לברדור'] },
      },
      thumbnail,
    },
    {
      id: 'breed-shih-tzu',
      names: {
        en: { label: 'Shih Tzu', aliases: ['Shi Tzu'] },
        he: { label: 'שי צו', aliases: ['שיצו', 'שיה צו'] },
      },
      thumbnail,
    },
    {
      id: 'breed-yorkshire-terrier',
      names: {
        en: { label: 'Yorkshire Terrier', aliases: ['Yorkie'] },
        he: { label: 'יורקשייר טרייר', aliases: ['יורקי', 'יורקשייר'] },
      },
      thumbnail,
    },
  ],
});
