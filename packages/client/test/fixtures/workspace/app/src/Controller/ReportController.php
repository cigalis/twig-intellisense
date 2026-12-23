<?php

namespace Other\Controller;

use App\Entity\Order;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Response;

// Only read when `twigIntellisense.symfony.console` is `app/bin/console`.
class ReportController extends AbstractController
{
    public function show(): Response
    {
        return $this->render('report/show.html.twig', ['order' => new Order('A-1')]);
    }
}
