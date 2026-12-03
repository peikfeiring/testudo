import { expect, test } from 'vitest'
import { gameworldFromUrl } from './gameworld.ts'

test('recognises a gameworld and its speed', () => {
  expect(gameworldFromUrl('https://ts5.x3.europe.travian.com/build.php?id=39')).toEqual({
    host: 'ts5.x3.europe.travian.com',
    speed: 3,
  })
})

test('ignores pages that are not a gameworld', () => {
  expect(gameworldFromUrl('https://www.travian.com/international')).toBeNull()
  expect(gameworldFromUrl('https://ts5.x3.europe.travian.com.example.org/')).toBeNull()
})
