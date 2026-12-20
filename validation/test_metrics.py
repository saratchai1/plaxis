import unittest
from validation.metrics import metrics


def point(sample, y, predicted, split="validation"):
    return dict(source="synthetic",sample=str(sample),split=split,quantity="settlement",
                unit="m",observed=str(y),predicted=str(predicted),uncertainty="0.5")


class TestMetrics(unittest.TestCase):
    def test_split_and_zeros(self):
        item,=metrics([point(0,0,1),point(1,2,1),point(2,55,0,"calibration")])
        for key, value in dict(samples=2,mae=1,bias=0,rmse=1,maxAbsolute=1,nrmseByRange=.5,
                               mapePercent=50,relativeSamples=1,rmsInUncertaintyUnits=2).items():
            self.assertEqual(item[key],value)
        item,=metrics([point(1,0,0)])
        self.assertIsNone(item["nrmseByRange"])
        self.assertIsNone(item["mapePercent"])

    def test_fail_closed(self):
        for rows in [[],[point(0,1,2,'calibration')],[point(1,3,2),point(1,3,2,'calibration')],
                     [point(2,'nan',3)],[point(1,1,1,'unknown')]]:
            with self.assertRaises(ValueError):
                metrics(rows)
